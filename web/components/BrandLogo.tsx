import Image from "next/image";

type BrandLogoProps = {
  priority?: boolean;
  size?: "nav" | "footer";
};

/** The same brand lockup, token-coloured for each surface theme. */
export function BrandLogo({ priority = false, size = "nav" }: BrandLogoProps) {
  const imageSize = size === "footer" ? "h-9" : "h-8";

  return (
    <span className="brand-logo inline-flex shrink-0 items-center px-1 py-1" role="img" aria-label="BankerAI">
      <Image
        src="/bankerai-logo-dark.png"
        alt=""
        width={287}
        height={100}
        priority={priority}
        sizes={size === "footer" ? "104px" : "92px"}
        className={`brand-logo-dark ${imageSize} w-auto object-contain`}
      />
      <Image
        src="/bankerai-logo-light.png"
        alt=""
        width={287}
        height={100}
        priority={priority}
        sizes={size === "footer" ? "104px" : "92px"}
        className={`brand-logo-light ${imageSize} w-auto object-contain`}
      />
    </span>
  );
}
