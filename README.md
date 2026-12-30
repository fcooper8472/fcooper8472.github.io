# ferguscooper.uk

Fergus Cooper's personal website, at <https://ferguscooper.uk/>.

## Running it locally

The site is built with [Zensical](https://zensical.org/), from the Markdown in `docs/` and the settings in `zensical.toml`.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/zensical serve                          # http://localhost:8000, rebuilds on save
.venv/bin/zensical build --clean --strict         # as CI builds it
```

A page with `under_construction: true` in its front matter gets a notice under its title, saying when it last changed ("Last updated 3 days ago").
The date is the page's last commit, so the strict build fails on a new page until it is committed (the plain build and `serve` use the build date instead).
Such a page takes its title from `nav` in `zensical.toml`, and has no `#` heading of its own.

## House rules

The site promises its visitors no cookies, anonymous visit counts with public statistics, nothing loaded from other sites but Plausible's script, and nothing stored in the browser but their choice of light or dark mode (`docs/privacy.md`).
So no cookie consent banner is needed, and none must ever be.
To keep it that way:

- **Analytics is Plausible only:** cookieless, on Oxford RSE's server, added to every page by `overrides/main.html` from `extra.plausible.script` in `zensical.toml`.
  Its dashboard is embedded on the analytics page (`docs/analytics.md`), the one page with a frame from another site.
- **Nothing else from other sites:** no Google Fonts (`theme.font` is false; the fonts are in `docs/assets/fonts/`), no embedded videos, maps or posts (link to them instead), and no theme features that load from a CDN (Mermaid diagrams, maths, image lightboxes).
- **Nothing stored but the light or dark mode:** no `announce.dismiss`, no instant navigation, and no `repo_url` (with it, the theme fetches the repository's star counts from api.github.com and keeps them in session storage).
- **Cloudflare stays DNS only:** the domain's records are not proxied, so Cloudflare can't add cookies or scripts to the pages (checked weekly, see below).

Anything that would change what the privacy policy says is a decision: update `docs/privacy.md` and the checks with it.

## Automated checks

Every pull request and every push to `main` runs these, and `main` is only deployed if they pass:

- **The build:** `zensical build --strict`, which fails on broken links between pages.
- **Links within the site:** `tests/check_links.py site` checks that every link and resource on every built page (including the footer, images, icons, scripts and link previews) leads to a file in the build, and every `#anchor` to an element on its page.
- **Accessibility and privacy:** `tests/check_site.py` loads every page of the built site in headless Chromium and checks it against WCAG 2.2 AA with axe-core, in light and dark mode, and with the phone menu open.
  It also checks reflow at 320 px, wider text spacing, reduced motion and visible keyboard focus, and that the site sets no cookies, stores nothing but the light or dark mode, and loads nothing from other sites but Plausible (whose visit counts are answered in the browser, so the checks count nothing).
- **The workflows:** zizmor audits `.github/` for security problems, on pull requests and weekly.
- **The live site:** weekly, `tests/check_live.py` checks that the domain resolves only to GitHub Pages, that every response comes from GitHub with no cookies or Cloudflare headers, and that HTTP, `www` and the github.io address redirect to `https://ferguscooper.uk/`.
  Run it locally with `python3 tests/check_live.py`.
- **Links to other sites:** weekly, `tests/check_links.py --external` reads the live site's pages from its sitemap and requests every address on another site that they link to or load, one at a time.
  It fails only on broken links (404, 410, other error statuses, missing domains, failed secure connections).
  Sites that refuse automated requests (a Cloudflare challenge, LinkedIn's status 999, too many requests, a timeout, or a host listed in `tests/link_exceptions.toml`) are listed as not checked, and permanent redirects as worth updating, in the run's summary and as annotations (errors, warnings and notices); the check never tries to get past a block.
  Run it locally with `python3 tests/check_links.py --external`.

To run the site checks locally:

```bash
.venv/bin/pip install -r requirements-test.txt
.venv/bin/playwright install chromium             # once
npm ci --ignore-scripts                           # axe-core
.venv/bin/zensical build --clean --strict
.venv/bin/python tests/check_links.py site
.venv/bin/python tests/check_site.py site node_modules/axe-core/axe.min.js
```

Dependabot proposes updates to the actions and to the Python and npm dependencies weekly, after a 14-day cooldown.

## Logo and icons

The "fc" monogram in the header, and the site's tab and home-screen icons, are made by `tools/monogram/monogram.py` from Noto Sans: see `tools/monogram/README.md`.

## Licences

The code in this repository is released under the MIT licence (`LICENSE`).
The writing in `docs/` is not covered by it, and nor are the photo and the monogram.

Third-party assets keep their own licences, and are credited on the site's credits page (`docs/credits.md`), along with the theme's icons (Font Awesome Free, CC BY 4.0; Lucide, ISC).
Anything new from others goes on both.

| Asset | Location | Licence |
| :- | :- | :- |
| Photo of Fergus Cooper, by [John Cairns](https://www.johncairns.co.uk/) | `docs/assets/images/fergus-cooper-*` | © John Cairns, used with permission; not for reuse. Credited on the credits page (`docs/credits.md`, linked from every page's footer) and in each file's metadata. |
| Noto Sans, from [Fontsource](https://fontsource.org/) 5.3.0 | `docs/assets/fonts/` | SIL Open Font License 1.1 (`OFL-NotoSans.txt`) |
| JetBrains Mono, from [Fontsource](https://fontsource.org/) 6.0.1 | `docs/assets/fonts/` | SIL Open Font License 1.1 (`OFL-JetBrainsMono.txt`) |
