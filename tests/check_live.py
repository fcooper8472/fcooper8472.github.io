"""Check the live site is served straight from GitHub Pages, never through
Cloudflare's proxy. Run on a schedule (CI runs it weekly):

    python3 tests/check_live.py

Cloudflare is the domain's DNS only: its records must stay "DNS only" (grey
cloud). A proxied record would pass every visit through Cloudflare, which can
set cookies (such as __cf_bm) and add scripts to the pages, and the checks on
the built site would never see it. So this checks the live domain:
  - DNS: the apex and www resolve to GitHub Pages' addresses only, IPv4 and
    IPv6 (a proxied record resolves to Cloudflare's);
  - every response comes from GitHub, with no cookies, no Cloudflare headers
    and nothing from Cloudflare's /cdn-cgi/ in the page;
  - HTTP, www and the github.io address all redirect to https://ferguscooper.uk/.

Uses only the standard library.
Exits non-zero if anything fails, listing each problem.
"""

import http.client
import socket
import sys
from urllib.parse import urlsplit

DOMAIN = "ferguscooper.uk"
HOME = f"https://{DOMAIN}/"
# GitHub Pages' addresses, from GitHub's docs on custom apex domains.
GITHUB_IPV4 = {f"185.199.{n}.153" for n in (108, 109, 110, 111)}
GITHUB_IPV6 = {f"2606:50c0:800{n}::153" for n in (0, 1, 2, 3)}
# URL, the status it should give, and where it should redirect to.
RESPONSES = [
    (HOME, 200, None),
    (f"{HOME}privacy/", 200, None),
    (f"{HOME}no-such-page/", 404, None),
    (f"http://{DOMAIN}/", 301, HOME),
    (f"https://www.{DOMAIN}/", 301, HOME),
    (f"http://www.{DOMAIN}/", 301, HOME),
    ("https://fcooper8472.github.io/", 301, HOME),
]
# Headers Cloudflare's proxy adds (with any starting "cf-", such as cf-ray).
CLOUDFLARE_HEADERS = {"nel", "report-to"}

failures = []


def fail(where, problem):
    failures.append(f"{where}: {problem}")


def check_dns():
    for host in (DOMAIN, f"www.{DOMAIN}"):
        for family, expected in ((socket.AF_INET, GITHUB_IPV4), (socket.AF_INET6, GITHUB_IPV6)):
            try:
                found = {info[4][0] for info in socket.getaddrinfo(host, 443, family, socket.SOCK_STREAM)}
            except socket.gaierror as error:
                fail(host, f"no {family.name} addresses ({error})")
                continue
            if found != expected:
                fail(host, f"{family.name} addresses are {sorted(found)}, not GitHub Pages' {sorted(expected)}")


def check_response(url, status, location):
    parts = urlsplit(url)
    connection = (http.client.HTTPSConnection if parts.scheme == "https" else http.client.HTTPConnection)(parts.hostname, timeout=30)
    try:
        connection.request("GET", parts.path or "/", headers={"User-Agent": "ferguscooper.uk live check"})
        response = connection.getresponse()
        body = response.read()
    except OSError as error:
        fail(url, f"could not fetch ({error})")
        return
    finally:
        connection.close()
    headers = {name.lower(): value for name, value in response.getheaders()}
    if response.status != status:
        fail(url, f"status {response.status}, not {status}")
    if location and headers.get("location") != location:
        fail(url, f"redirects to {headers.get('location')}, not {location}")
    if headers.get("server") != "GitHub.com":
        fail(url, f"served by {headers.get('server')}, not GitHub.com")
    if "set-cookie" in headers:
        fail(url, f"sets a cookie: {headers['set-cookie']}")
    cloudflare = sorted(name for name in headers if name.startswith("cf-") or name in CLOUDFLARE_HEADERS)
    if cloudflare:
        fail(url, f"has Cloudflare headers: {', '.join(cloudflare)}")
    if b"/cdn-cgi/" in body:
        fail(url, "page includes something from Cloudflare's /cdn-cgi/")


check_dns()
for url, status, location in RESPONSES:
    check_response(url, status, location)

if failures:
    print(f"{len(failures)} problems:")
    print("\n".join(failures))
    sys.exit(1)
print("No problems found.")
