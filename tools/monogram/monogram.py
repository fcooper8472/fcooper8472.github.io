# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools[woff]~=4.69", "playwright~=1.66"]
# ///
"""Make a monogram tile (letters on a rounded square) for a site's logo and icons.

Writes to OUT_DIR:
  monogram.svg          the tile, for a header logo and an SVG favicon
  monogram-32.png       the tile at 32 px, for browsers without SVG favicons
  apple-touch-icon.png  a square, opaque version at 180 px (iOS rounds it)

The letters are the font's own outlines, so the SVG needs no font to show.
They are scaled to a share of the tile's width and centred on their outlines.
The defaults are ferguscooper.uk's: "fc" in Noto Sans ExtraBold, set tight,
white on #2f5d46. A variable font is set at --weight; a static one as it is.

    uv run tools/monogram/monogram.py FONT OUT_DIR [options]

The PNGs are drawn in Chromium by Playwright: run `playwright install
chromium` once if it asks.
"""

import argparse
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont


def number(x):
    """Coordinates to two decimal places: a hundredth of the tile is plenty."""
    return f"{x:.2f}".rstrip("0").rstrip(".")


def letters_path(font_file, text, weight, tracking, width_share):
    """The text's outline as an SVG path in a 100 x 100 box, centred."""
    font = TTFont(font_file)
    if "fvar" in font:
        font = instantiateVariableFont(font, {"wght": weight})
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()

    # Each letter's offset, and the outlines' bounds, in font units.
    placed, x, bounds = [], 0, BoundsPen(glyphs)
    for ch in text:
        glyph = glyphs[cmap[ord(ch)]]
        placed.append((glyph, x))
        glyph.draw(TransformPen(bounds, (1, 0, 0, 1, x, 0)))
        x += glyph.width + tracking
    x0, y0, x1, y1 = bounds.bounds

    # Scale to the width share and centre; SVG's y runs down, the font's up.
    scale = 100 * width_share / (x1 - x0)
    left = (100 - (x1 - x0) * scale) / 2 - x0 * scale
    top = (100 - (y1 - y0) * scale) / 2 + y1 * scale
    pen = SVGPathPen(glyphs, ntos=number)
    for glyph, dx in placed:
        glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, left + dx * scale, top)))
    return pen.getCommands()


def tile(path, bg, fg, radius):
    corner = f' rx="{radius:g}"' if radius else ""
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
        f'<rect width="100" height="100"{corner} fill="{bg}"/>'
        f'<path fill="{fg}" d="{path}"/>'
        "</svg>\n"
    )


def rasterise(jobs):
    """Draw each (svg, png path, size) in Chromium, keeping transparency."""
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for svg, target, size in jobs:
            page = browser.new_page(viewport={"width": size, "height": size})
            page.set_content(
                "<style>html,body{margin:0;background:transparent}"
                f"svg{{display:block;width:{size}px;height:{size}px}}</style>" + svg
            )
            page.screenshot(path=str(target), omit_background=True)
            page.close()
        browser.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("font", type=Path, help="a .ttf, .otf, .woff or .woff2 file")
    parser.add_argument("out", type=Path, help="the folder to write to")
    parser.add_argument("--text", default="fc")
    parser.add_argument("--weight", type=float, default=800, help="for a variable font (default 800)")
    parser.add_argument("--tracking", type=float, default=-60, help="space between letters, in font units (default -60)")
    parser.add_argument("--width-share", type=float, default=0.62, help="the letters' share of the tile's width (default 0.62)")
    parser.add_argument("--radius", type=float, default=22, help="corner radius, out of 100 (default 22)")
    parser.add_argument("--bg", default="#2f5d46")
    parser.add_argument("--fg", default="#fff")
    args = parser.parse_args()

    path = letters_path(args.font, args.text, args.weight, args.tracking, args.width_share)
    rounded, square = tile(path, args.bg, args.fg, args.radius), tile(path, args.bg, args.fg, 0)
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / "monogram.svg").write_text(rounded)
    rasterise([
        (rounded, args.out / "monogram-32.png", 32),
        (square, args.out / "apple-touch-icon.png", 180),
    ])
    print("Wrote monogram.svg, monogram-32.png and apple-touch-icon.png to", args.out)


if __name__ == "__main__":
    main()
