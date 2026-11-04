# BankerAI logo kit

The mark is **the called B**: a custom heavy B with the pick marked beside it,
called before kickoff. It replaced two looks on 4 Nov 2026: the green hexagon
"BA" logo and the teal gradient B-and-dot icon. The live site, icons, WhatsApp
avatar and share images all come from this kit.

Presentation: `board/board.html` (slides in `board/slides/`). The three concepts
it was chosen from are in `concepts/`.

## 1. The logo

| Version | Use it for | File |
|---|---|---|
| Horizontal lockup | Default. Headers, documents, partner material | `svg/bankerai-horizontal-*.svg` |
| Stacked lockup | Square spaces: QR cards, posters, profile banners | `svg/bankerai-stacked-*.svg` |
| Symbol | Where the name is already nearby, or space is tight | `svg/bankerai-symbol*.svg` |
| Small-size symbol | 32 px and below. The dot is larger so it survives | `svg/bankerai-symbol-small.svg` |
| App icon | Teal tile, ink B, gold dot | `svg/icon-*.svg`, `icons/` |

Every file is outlined paths. Nothing needs a font installed.

## 2. Clear space

Keep empty space around the logo at least as wide as the **B's stem** (about a
quarter of the B's height) on every side. Nothing else goes in that space:
text, other logos or the edge of the page.

## 3. Minimum size

| | Digital | Print |
|---|---|---|
| Horizontal lockup | 100 px wide | 25 mm wide |
| Stacked lockup | 64 px wide | 16 mm wide |
| Symbol | 32 px (16 px with the small-size cut) | 6 mm |

## 4. Colour

| Name | HEX | RGB | CMYK (approx.) | Role |
|---|---|---|---|---|
| Teal | `#00A19B` | 0 161 155 | 100 0 4 37 | Logo on dark surfaces; app-icon tile |
| Deep teal | `#006B67` | 0 107 103 | 100 0 4 58 | Logo on light surfaces |
| Ink | `#090C0C` | 9 12 12 | 25 0 0 95 | Logo on teal, ice or gold; dark surfaces |
| Gold | `#F0C34A` | 240 195 74 | 0 19 69 6 | The dot, and only the dot |
| Ice | `#E4DDD3` | 228 221 211 | 0 3 7 11 | Light backgrounds and text on dark |

CMYK values are straight conversions. Proof them with the printer before a
large run. There is no Pantone match yet.

**The dot is always gold**, except in one-colour versions (black, white or a
single brand colour), where it takes the same colour as the B.

Approved pairings:
- teal logo on ink
- deep-teal logo on white or ice
- ink logo on teal
- white logo on any dark photo with enough contrast

Teal on ink is about 6:1 contrast, and deep teal on white about 6.4:1.

## 5. Typography

The wordmark is Space Grotesk Bold, converted to outlines. The font is SIL Open
Font License and the site already uses it for headings. Pair it with Inter for
body text, as the site does.

## 6. Don'ts

- Don't recolour the dot, move it or drop it, except in one-colour versions.
- Don't type "BankerAI" in a font next to the symbol. Use a lockup file.
- Don't add gradients, shadows, outlines or effects. The old gradient tile is retired.
- Don't put the hexagon "BA" logo back anywhere. It is retired.
- Don't stretch, rotate or rearrange the parts.
- Don't place the logo next to odds, bookmaker logos or anything that suggests BankerAI takes bets.

## 7. Partners

Venue and media partners in the pilot can use:
- the stacked or horizontal lockup from `png/`
- the colours above
- the 18+ line on any customer-facing piece

They need no other approval for that use.

## Rebuilding

`source/build_kit.py` draws everything from code: SVG masters, lockups, icon
artwork, and `web/lib/brandMark.ts`, which the site renders. Change the
geometry there, never in the SVGs or the TypeScript, then re-run:

```bash
python3 source/build_kit.py <SpaceGrotesk woff2/ttf> . ../../web/lib/brandMark.ts
```

Then re-render the PNGs and web icons. The commands are in the commit that added
this kit.

## Open items

- **No trademark search has been done on the mark yet.** Run one before
  printing at volume.
- The Android app keeps its old icon until it is rebuilt with
  `icons/play-store-icon-512.png`. The app's web views already show the new icons.
- The Play Store feature graphic (`web/public/feature-graphic.png`) has no
  logo on it. Update it when the store listing is next edited.
- The Remotion ad (`marketing/bankerai-remotion-ad`) still uses the old logo
  in its rendered video.
