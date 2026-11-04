"""Build the BankerAI logo kit: SVG masters, lockups and icon artwork.

The symbol is concept A from marketing/brand/concepts: a custom heavy B with the
pick marked beside it. The wordmark is Space Grotesk Bold (SIL Open Font
License, which permits logo use), converted to outlines so no machine needs the
font installed.

    python3 build_kit.py <space-grotesk.woff2 or .ttf> <out dir>

The font argument can be the variable Space Grotesk that next/font writes into
web/.next/static/media, or any Space Grotesk file with a wght axis or a Bold.
"""
import os
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

FONT, OUT = sys.argv[1], sys.argv[2]
SVG_DIR = os.path.join(OUT, "svg")
os.makedirs(SVG_DIR, exist_ok=True)

TEAL, DEEP, INK, GOLD, ICE, WHITE = "#00A19B", "#006B67", "#090C0C", "#F0C34A", "#E4DDD3", "#FFFFFF"

# The B: cap height 176 (y 40-216), stem 48. The bottom bowl is wider and
# taller than the top so the letter stands rather than tips.
B = ("M40 40H139A41 41 0 0 1 139 122H143A47 47 0 0 1 143 216H40Z"
     "M88 76H123A15 15 0 0 1 123 106H88Z"
     "M88 138H127A19 19 0 0 1 127 176H88Z")
# The pick. Sits 6 units above cap height, the usual overshoot for a round form.
DOT = (216, 52, 18)
# Small-size cut: a bigger dot set a little lower, so it survives 16 px.
DOT_SMALL = (217, 56, 25)
SYMBOL_BOX = (40, 34, 234, 216)        # x0 y0 x1 y1 of B + dot
SYMBOL_BOX_SMALL = (40, 31, 242, 216)


def fmt(v):
    s = f"{v:.2f}".rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


def doc(body, box, title):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{fmt(x0)} {fmt(y0)} {fmt(w)} {fmt(h)}" '
            f'width="{fmt(w)}" height="{fmt(h)}"><title>{title}</title>{body}</svg>\n')


def write(name, text):
    with open(os.path.join(SVG_DIR, name), "w") as f:
        f.write(text)


def symbol(fill, dot_fill, dot=DOT, tx=0.0, ty=0.0, k=1.0):
    g = f' transform="translate({fmt(tx)} {fmt(ty)}) scale({fmt(k)})"' if (tx or ty or k != 1) else ""
    return (f'<g{g}><path fill="{fill}" fill-rule="evenodd" d="{B}"/>'
            f'<circle fill="{dot_fill}" cx="{dot[0]}" cy="{dot[1]}" r="{dot[2]}"/></g>')


# ---- wordmark ----------------------------------------------------------------
font = TTFont(FONT)
# A location-aware glyph set applies the variation deltas to outlines and
# advances. instantiateVariableFont mangled this subset (foot serifs on n, r and I
# that the real Bold does not have), so it is not used.
glyphs = font.getGlyphSet(location={"wght": 700}) if "fvar" in font else font.getGlyphSet()
cmap = font.getBestCmap()
cap_units = font["OS/2"].sCapHeight

# Optical spacing, in font units at 1000/em, applied after each listed pair.
# Space Grotesk's own kerning is in GPOS, which fontTools does not apply, so the
# pairs that matter in this one word are set by eye from the renders.
TRACK = -12
KERN = {"Ba": -8, "rA": -42, "AI": 6, "nk": -4, "ke": -10, "er": -6}


def wordmark(text, cap_height, x, baseline, fill):
    k = cap_height / cap_units
    cursor = 0.0
    parts = []
    for i, ch in enumerate(text):
        name = cmap[ord(ch)]
        pen = SVGPathPen(glyphs, ntos=fmt)
        glyphs[name].draw(TransformPen(pen, (k, 0, 0, -k, x + cursor * k, baseline)))
        parts.append(pen.getCommands())
        cursor += glyphs[name].width + TRACK
        if i + 1 < len(text):
            cursor += KERN.get(text[i:i + 2], 0)
    width = (cursor - TRACK) * k
    return f'<path fill="{fill}" d="{"".join(parts)}"/>', width


WORD = "BankerAI"

# ---- symbol masters (256 canvas, centred) -------------------------------------
centre = (-9, -2)  # moves the 40-234 x 34-216 group onto the canvas optical centre
canvas = (0, 0, 256, 256)
write("bankerai-symbol.svg", doc(symbol(TEAL, GOLD, tx=centre[0], ty=centre[1]), canvas, "BankerAI"))
write("bankerai-symbol-deep.svg", doc(symbol(DEEP, GOLD, tx=centre[0], ty=centre[1]), canvas, "BankerAI"))
write("bankerai-symbol-ink.svg", doc(symbol(INK, GOLD, tx=centre[0], ty=centre[1]), canvas, "BankerAI"))
write("bankerai-symbol-black.svg", doc(symbol("#000000", "#000000", tx=centre[0], ty=centre[1]), canvas, "BankerAI"))
write("bankerai-symbol-white.svg", doc(symbol(WHITE, WHITE, tx=centre[0], ty=centre[1]), canvas, "BankerAI"))
write("bankerai-symbol-small.svg",
      doc(symbol(INK, GOLD, dot=DOT_SMALL, tx=-13, ty=-1.5), canvas, "BankerAI"))

# ---- lockups -----------------------------------------------------------------
H_CAP = 100            # wordmark cap height against the B's 176
H_GAP = 38             # dot edge to wordmark
S_CAP = 64
S_GAP = 46


def horizontal(fill, dot_fill, word_fill=None):
    x = SYMBOL_BOX[2] + H_GAP
    baseline = 128 + H_CAP / 2      # wordmark centred on the B's cap height
    word, w = wordmark(WORD, H_CAP, x, baseline, word_fill or fill)
    box = (SYMBOL_BOX[0], SYMBOL_BOX[1], x + w, 216)
    return doc(symbol(fill, dot_fill) + word, box, "BankerAI")


def stacked(fill, dot_fill, word_fill=None):
    word, w = wordmark(WORD, S_CAP, 0, 0, word_fill or fill)
    baseline = 216 + S_GAP + S_CAP
    b_centre = 115 + 6               # the B's optical centre, nudged towards the dot
    x = b_centre - w / 2
    word, w = wordmark(WORD, S_CAP, x, baseline, word_fill or fill)
    x0, x1 = min(x, SYMBOL_BOX[0]), max(x + w, SYMBOL_BOX[2])
    return doc(symbol(fill, dot_fill) + word, (x0, SYMBOL_BOX[1], x1, baseline), "BankerAI")


for name, (fill, dot) in {
    "teal": (TEAL, GOLD),       # on ink and dark surfaces: the site default
    "deep": (DEEP, GOLD),       # on light surfaces
    "ink": (INK, GOLD),         # on teal, ice or gold
    "black": ("#000000", "#000000"),
    "white": (WHITE, WHITE),
}.items():
    write(f"bankerai-horizontal-{name}.svg", horizontal(fill, dot))
    write(f"bankerai-stacked-{name}.svg", stacked(fill, dot))

word, w = wordmark(WORD, H_CAP, 0, H_CAP, TEAL)
write("bankerai-wordmark-teal.svg", doc(word, (0, 0, w, H_CAP), "BankerAI"))


# ---- icon artwork ------------------------------------------------------------
def tile(size, width_frac, dot=DOT_SMALL, box=SYMBOL_BOX_SMALL, bg=TEAL, rx=0, lift=0.015):
    """Full-bleed (or rounded) teal tile with the ink B and gold dot centred."""
    bw, bh = box[2] - box[0], box[3] - box[1]
    k = size * width_frac / bw
    tx = size / 2 - (box[0] + bw / 2) * k
    ty = size / 2 - (box[1] + bh / 2) * k - size * lift
    body = (f'<rect width="{size}" height="{size}" rx="{rx}" fill="{bg}"/>'
            + symbol(INK, GOLD, dot=dot, tx=tx, ty=ty, k=k))
    return doc(body, (0, 0, size, size), "BankerAI")


write("icon-any.svg", tile(512, 0.56))                   # icon-192/512, apple-icon
write("icon-favicon.svg", tile(512, 0.70, rx=112))       # browser tab: rounded, mark as large as it reads
write("icon-maskable.svg", tile(512, 0.46))              # Android adaptive: inside the 40 % safe circle
write("icon-avatar.svg", tile(1024, 0.48))               # WhatsApp / social: circle crop


# ---- path data for the web app -------------------------------------------------
# The nav, footer and share images draw the mark inline from these strings, so
# the site renders exactly the geometry in svg/ and needs no image request.
if len(sys.argv) > 3:
    lock_x = SYMBOL_BOX[2] + H_GAP
    lock_word, lock_w = wordmark(WORD, H_CAP, lock_x, 128 + H_CAP / 2, "")
    lock_word_d = lock_word.split(' d="')[1].rstrip('"/>')
    word_only, word_w = wordmark(WORD, H_CAP, 0, H_CAP, "")
    word_only_d = word_only.split(' d="')[1].rstrip('"/>')
    k = 512 * 0.56 / (SYMBOL_BOX_SMALL[2] - SYMBOL_BOX_SMALL[0])
    tx = 256 - (SYMBOL_BOX_SMALL[0] + (SYMBOL_BOX_SMALL[2] - SYMBOL_BOX_SMALL[0]) / 2) * k
    ty = 256 - (SYMBOL_BOX_SMALL[1] + (SYMBOL_BOX_SMALL[3] - SYMBOL_BOX_SMALL[1]) / 2) * k - 512 * 0.015
    with open(sys.argv[3], "w") as f:
        f.write(f'''// Generated by marketing/brand/source/build_kit.py. Do not edit by hand:
// change the builder and re-run it, so the kit and the site stay one drawing.

/** The B, on the symbol's 256 grid (cap height y 40-216). evenodd. */
export const BRAND_B = "{B}";

/** The pick dot beside the B, at display sizes. */
export const BRAND_DOT = {{ cx: {DOT[0]}, cy: {DOT[1]}, r: {DOT[2]} }} as const;

/** The small-size dot, larger so it survives app-icon and favicon sizes. */
export const BRAND_DOT_SMALL = {{ cx: {DOT_SMALL[0]}, cy: {DOT_SMALL[1]}, r: {DOT_SMALL[2]} }} as const;

/** Horizontal lockup: symbol at its own coordinates, wordmark beside it. */
export const BRAND_LOCKUP_VIEWBOX = "{fmt(SYMBOL_BOX[0])} {fmt(SYMBOL_BOX[1])} {fmt(lock_x + lock_w - SYMBOL_BOX[0])} {fmt(SYMBOL_BOX[3] - SYMBOL_BOX[1])}";
export const BRAND_LOCKUP_WORDMARK = "{lock_word_d}";

/** The wordmark alone, cap height 100, origin top-left. */
export const BRAND_WORDMARK_VIEWBOX = "0 0 {fmt(word_w)} {H_CAP}";
export const BRAND_WORDMARK = "{word_only_d}";

/** Placement of the symbol on a 512 app-icon tile (matches svg/icon-any.svg). */
export const BRAND_ICON_TRANSFORM = "translate({fmt(tx)} {fmt(ty)}) scale({fmt(k)})";

export const BRAND_COLOURS = {{
  teal: "{TEAL}",
  deep: "{DEEP}",
  ink: "{INK}",
  gold: "{GOLD}",
  ice: "{ICE}",
}} as const;
''')
print("built", OUT)
