import {
  BRAND_B,
  BRAND_COLOURS,
  BRAND_DOT_SMALL,
  BRAND_ICON_TRANSFORM,
  BRAND_WORDMARK,
  BRAND_WORDMARK_VIEWBOX,
} from "@/lib/brandMark";

/**
 * The brand for next/og share images. Satori renders inline SVG but loads no
 * external fonts under our CSP, so the mark and the wordmark are drawn as
 * outlines rather than typed in the system sans.
 */
export function OgBrandIcon({ size, radius }: { size: number; radius: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512">
      <rect width="512" height="512" rx={(radius / size) * 512} fill={BRAND_COLOURS.teal} />
      <g transform={BRAND_ICON_TRANSFORM}>
        <path fill={BRAND_COLOURS.ink} fillRule="evenodd" d={BRAND_B} />
        <circle fill={BRAND_COLOURS.gold} cx={BRAND_DOT_SMALL.cx} cy={BRAND_DOT_SMALL.cy} r={BRAND_DOT_SMALL.r} />
      </g>
    </svg>
  );
}

export function OgWordmark({ capHeight, color }: { capHeight: number; color: string }) {
  const [, , w, h] = BRAND_WORDMARK_VIEWBOX.split(" ").map(Number);
  return (
    <svg width={(w / h) * capHeight} height={capHeight} viewBox={BRAND_WORDMARK_VIEWBOX}>
      <path fill={color} d={BRAND_WORDMARK} />
    </svg>
  );
}
