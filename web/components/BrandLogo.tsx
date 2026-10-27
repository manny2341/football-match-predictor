type BrandLogoProps = {
  priority?: boolean;
  size?: "nav" | "footer";
};

/** The same brand lockup, token-coloured for each surface theme. */
export function BrandLogo({ size = "nav" }: BrandLogoProps) {
  return (
    <span className="brand-logo inline-flex shrink-0 items-center px-1 py-1" role="img" aria-label="BankerAI">
      <span
        aria-hidden="true"
        className={`brand-logo-mask ${size === "footer" ? "brand-logo-mask-footer" : ""}`}
      />
    </span>
  );
}
