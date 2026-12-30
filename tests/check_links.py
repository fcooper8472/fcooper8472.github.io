"""Check the site's links: within the built site on every change, and to
other sites weekly.

    python3 tests/check_links.py site          # links within the built site
    python3 tests/check_links.py --external    # links to other sites, from the live site

Within the site (CI runs it after every build): every link and resource on
every page of the built site (links, images, scripts, styles, icons, and the
link previews' absolute addresses) must lead to a file in the build, and every
#anchor to an element on its page. No network requests.

To other sites (CI runs it weekly): reads the live site's pages from its
sitemap and requests every address on another site that they link to or load,
one at a time, with an honest User-Agent and a pause between requests. Each
address is either:
  - broken (fails the check): not found or gone (404, 410), any other error
    status, a domain that doesn't exist, or a failed secure connection;
  - not checked (listed only): the site refused an automated request, with a
    Cloudflare bot challenge, LinkedIn's status 999, too many requests (429),
    a timeout, or an error from a host listed in tests/link_exceptions.toml;
    the check never tries to get past such blocks;
  - moved (listed only): a permanent redirect to a different address, worth
    updating the link to (http to https, www and a trailing slash aside).
Timeouts, server errors (5xx) and 429 are tried once more, after a pause.

Uses only the standard library.
Exits non-zero if anything is broken, listing each problem with the pages that
link to it. In GitHub Actions the results also go in the run's summary, and
each one is an annotation (broken: error; not checked: warning; moved: notice).
"""

import http.client
import os
import socket
import ssl
import sys
import time
import tomllib
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, urlunsplit
from xml.etree import ElementTree

DOMAIN = "ferguscooper.uk"
ORIGIN = f"https://{DOMAIN}"
USER_AGENT = "ferguscooper.uk link checker (+https://github.com/fcooper8472/fcooper8472.github.io)"
EXCEPTIONS = Path(__file__).with_name("link_exceptions.toml")
PAUSE = 1.0  # seconds between requests to other sites
TIMEOUTS = (15, 45)  # first try, retry
# Attributes holding an address, by element; meta tags by their property.
ADDRESS_ATTRIBUTES = {
    "a": ("href",),
    "link": ("href",),
    "script": ("src",),
    "img": ("src", "srcset"),
    "source": ("src", "srcset"),
    "iframe": ("src",),
}
META_PROPERTIES = {"og:image", "og:url"}
SKIPPED_SCHEMES = {"mailto", "tel", "javascript", "data"}


class Page(HTMLParser):
    """A page's addresses (each as written) and its elements' ids."""

    def __init__(self, html):
        super().__init__()
        self.addresses, self.ids = [], set()
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.add(attrs["id"])
        if tag == "a" and attrs.get("name"):
            self.ids.add(attrs["name"])
        if tag == "meta" and attrs.get("property") in META_PROPERTIES and attrs.get("content"):
            self.addresses.append(attrs["content"])
        for name in ADDRESS_ATTRIBUTES.get(tag, ()):
            value = attrs.get(name)
            if not value:
                continue
            if name == "srcset":
                self.addresses += [part.split()[0] for part in value.split(",") if part.strip()]
            else:
                self.addresses.append(value)


def resolve(page_url, address):
    """The absolute address, or None for one that isn't a page or file."""
    if urlsplit(address).scheme in SKIPPED_SCHEMES:
        return None
    return urljoin(page_url, address.strip())


# Within the built site.


def page_url(site, file):
    """The address a built file is served at."""
    path = file.relative_to(site).as_posix()
    if path == "index.html":
        return f"{ORIGIN}/"
    if path.endswith("/index.html"):
        return f"{ORIGIN}/{path.removesuffix('index.html')}"
    return f"{ORIGIN}/{path}"


def target_file(site, url):
    """The built file an address on this site leads to, or None."""
    path = urlsplit(url).path.lstrip("/")
    candidates = [site / path / "index.html"] if path.endswith("/") or not path else [site / path, site / path / "index.html"]
    return next((file for file in candidates if file.is_file()), None)


def check_internal(site):
    pages = {file: Page(file.read_text(encoding="utf-8")) for file in sorted(site.rglob("*.html"))}
    problems, checked = [], 0
    for file, page in pages.items():
        here = page_url(site, file)
        for address in page.addresses:
            url = resolve(here, address)
            if url is None or urlsplit(url).hostname != DOMAIN:
                continue
            checked += 1
            parts = urlsplit(url)
            if parts.scheme != "https":
                problems.append(f"{here}: {address} is not https")
                continue
            target = target_file(site, url)
            if target is None:
                problems.append(f"{here}: {address} leads to no file")
            elif parts.fragment and target.suffix == ".html":
                ids = pages[target].ids if target in pages else Page(target.read_text(encoding="utf-8")).ids
                if parts.fragment not in ids:
                    problems.append(f"{here}: {address} has no #{parts.fragment} on its page")
    print(f"Checked {checked} links and resources within {len(pages)} pages.")
    return list(dict.fromkeys(problems))  # once each, in order


# To other sites.


def fetch(url, method, timeout):
    """One request, without following redirects: (status, headers)."""
    parts = urlsplit(url)
    kind = http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection
    connection = kind(parts.hostname, parts.port, timeout=timeout)
    path = urlunsplit(("", "", parts.path or "/", parts.query, ""))
    try:
        connection.request(method, path, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
        response = connection.getresponse()
        if method == "GET":
            response.read(1 << 20)
        return response.status, {name.lower(): value for name, value in response.getheaders()}
    finally:
        connection.close()


def trivial_move(old, new):
    """A redirect that needn't change the link: to https, www or a trailing slash."""
    def plain(url):
        parts = urlsplit(url)
        host = (parts.hostname or "").removeprefix("www.")
        return host, parts.path.rstrip("/") or "/", parts.query
    return plain(old) == plain(new)


def follow(url, method, timeout):
    """Follow redirects: (final status, final headers, permanently moved to or None)."""
    moved, current = None, url
    for _ in range(10):
        status, headers = fetch(current, method, timeout)
        if status in (301, 302, 303, 307, 308) and "location" in headers:
            following = urljoin(current, headers["location"])
            if status in (301, 308) and moved is None and not trivial_move(current, following):
                moved = following
            elif status not in (301, 308):
                moved = None  # a temporary redirect: the link is still right
            current = following
            continue
        return status, headers, moved
    raise OSError("too many redirects")


def check_one(url, exceptions):
    """('ok' | 'broken' | 'unchecked', reason, moved to or None)."""
    host = urlsplit(url).hostname
    for attempt, timeout in enumerate(TIMEOUTS):
        if attempt:
            time.sleep(10)
        try:
            status, headers, moved = follow(url, "HEAD", timeout)
            if not 200 <= status < 300:
                status, headers, moved = follow(url, "GET", timeout)
        except socket.gaierror:
            return "broken", "the domain doesn't exist", None
        except ssl.SSLError as error:
            return "broken", f"secure connection failed ({error.reason})", None
        except (TimeoutError, socket.timeout):
            result = ("unchecked", "timed out", None)
            continue
        except (OSError, http.client.HTTPException) as error:
            result = ("broken", f"could not connect ({error!r})", None)
            continue
        if 200 <= status < 300:
            return "ok", "", moved
        if headers.get("cf-mitigated") == "challenge":
            return "unchecked", "Cloudflare bot challenge", None
        if status == 999:
            return "unchecked", "refuses automated requests (status 999)", None
        if host in exceptions:
            return "unchecked", f"status {status}; {exceptions[host]}", None
        if status in (404, 410):
            return "broken", f"status {status}", None
        result = ("unchecked", "too many requests (429)", None) if status == 429 else ("broken", f"status {status}", None)
        if status != 429 and status < 500:
            return result
    return result


def live_pages():
    connection = http.client.HTTPSConnection(DOMAIN, timeout=30)
    connection.request("GET", "/sitemap.xml", headers={"User-Agent": USER_AGENT})
    response = connection.getresponse()
    body = response.read()
    connection.close()
    if response.status != 200:
        sys.exit(f"{ORIGIN}/sitemap.xml: status {response.status}")
    namespace = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    return [loc.text.strip() for loc in ElementTree.fromstring(body).findall("s:url/s:loc", namespace)]


def get_page(url):
    parts = urlsplit(url)
    connection = http.client.HTTPSConnection(parts.hostname, timeout=30)
    connection.request("GET", parts.path or "/", headers={"User-Agent": USER_AGENT})
    response = connection.getresponse()
    body = response.read().decode("utf-8")
    connection.close()
    if response.status != 200:
        sys.exit(f"{url}: status {response.status}")
    return Page(body)


def check_external():
    exceptions = {host: entry["reason"] for host, entry in tomllib.loads(EXCEPTIONS.read_text()).items()}
    found = {}  # address -> pages linking to it
    pages = live_pages()
    for url in pages:
        for address in get_page(url).addresses:
            target = resolve(url, address)
            if target and urlsplit(target).scheme in ("http", "https") and urlsplit(target).hostname != DOMAIN:
                found.setdefault(target.split("#")[0], set()).add(urlsplit(url).path)
    print(f"Checking {len(found)} addresses on other sites, from {len(pages)} pages.")

    results = {"broken": [], "unchecked": [], "moved": []}
    for index, url in enumerate(sorted(found)):
        if index:
            time.sleep(PAUSE)
        outcome, reason, moved = check_one(url, exceptions)
        where = ", ".join(sorted(found[url]))
        if outcome != "ok":
            results[outcome].append(f"{url}: {reason} (on {where})")
        elif moved:
            results["moved"].append(f"{url}: moved to {moved} (on {where})")

    titles = {
        "broken": "Broken",
        "unchecked": "Not checked (the site refused an automated request)",
        "moved": "Moved (worth updating the link)",
    }
    summary = []
    for key, title in titles.items():
        if results[key]:
            summary += [f"### {title}", ""] + [f"- {line}" for line in results[key]] + [""]
    summary.append(f"{len(found)} addresses: {len(results['broken'])} broken, {len(results['unchecked'])} not checked, {len(results['moved'])} moved.")
    print("\n".join(summary))
    # In GitHub Actions: the summary on the run's page (GitHub sets
    # GITHUB_STEP_SUMMARY to a file for each step), and an annotation for
    # each result, shown at the top of the run's page and counted in its list
    # of runs.
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as out:
            out.write("## Links to other sites\n\n" + "\n".join(summary) + "\n")
    if os.environ.get("GITHUB_ACTIONS") == "true":
        levels = {"broken": ("error", "Broken link"), "unchecked": ("warning", "Link not checked"), "moved": ("notice", "Link moved")}
        for key, (level, title) in levels.items():
            for line in results[key]:
                message = line.replace("%", "%25").replace("\r", "%0D").replace("\n", "%0A")
                print(f"::{level} title={title}::{message}")
    return results["broken"]


if __name__ == "__main__":
    if sys.argv[1:] == ["--external"]:
        if check_external():
            sys.exit(1)
    elif len(sys.argv) == 2:
        problems = check_internal(Path(sys.argv[1]))
        if problems:
            print(f"{len(problems)} problems:")
            print("\n".join(problems))
            sys.exit(1)
        print("No problems found.")
    else:
        sys.exit(__doc__)
