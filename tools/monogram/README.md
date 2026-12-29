# Monogram

`monogram.py` makes the site's "fc" logo and icons: letters on a rounded square, as an SVG and two PNGs.
It takes the letters' outlines from a font file, so the SVG shows the same everywhere without the font.

It is one file that lists its own dependencies, so [uv](https://docs.astral.sh/uv/) can run it from anywhere.
To remake this site's files:

```bash
uv run tools/monogram/monogram.py docs/assets/fonts/noto-sans-latin-wght-normal.woff2 docs/assets/images
```

It writes:

- `monogram.svg`: the tile, used as the header logo and the SVG favicon (under 1 KB).
- `monogram-32.png`: the tile at 32 px, for browsers that can't show an SVG favicon.
- `apple-touch-icon.png`: a square, opaque version at 180 px, for phone home screens (iOS rounds the corners itself).

The text, weight, spacing, size, corner radius and colours are options: see `--help`.
The PNGs are drawn in headless Chromium by Playwright; if it asks, run `uv run --with playwright~=1.66 playwright install chromium` once.
