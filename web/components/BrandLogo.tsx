import { BRAND_B, BRAND_DOT, BRAND_LOCKUP_VIEWBOX, BRAND_LOCKUP_WORDMARK } from "@/lib/brandMark";

type BrandLogoProps = {
  priority?: boolean;
  size?: "nav" | "footer";
};

/**
 * The horizontal lockup, drawn inline from the kit's geometry. It replaced a
 * 113 KB PNG used as a CSS mask, which also could not carry the gold dot.
 * Colours come from tokens in globals.css so each theme gets its own.
 */
export function BrandLogo({ size = "nav" }: BrandLogoProps) {
  return (
    <span className="brand-logo inline-flex shrink-0 items-center px-1 py-1">
      <svg
        viewBox={BRAND_LOCKUP_VIEWBOX}
        className={size === "footer" ? "brand-logo-svg brand-logo-svg-footer" : "brand-logo-svg"}
        role="img"
        aria-label="BankerAI"
      >
        <path className="brand-logo-ink" fillRule="evenodd" d={BRAND_B} />
        <circle className="brand-logo-dot" cx={BRAND_DOT.cx} cy={BRAND_DOT.cy} r={BRAND_DOT.r} />
        <path className="brand-logo-ink" d={BRAND_LOCKUP_WORDMARK} />
      </svg>
    </span>
  );
}
