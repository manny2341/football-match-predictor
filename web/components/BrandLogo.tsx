import Image from "next/image";

type BrandLogoProps = {
  priority?: boolean;
  size?: "nav" | "footer";
};

/**
 * The supplied wordmark uses deep-green lettering intended for a light field.
 * Keeping that field inside the component preserves contrast in both site
 * themes and gives every rendered brand surface the same treatment.
 */
export function BrandLogo({ priority = false, size = "nav" }: BrandLogoProps) {
  const imageSize = size === "footer" ? "h-9" : "h-8";

  return (
    <span className="inline-flex shrink-0 items-center rounded-xl bg-[#f3f1e8] px-2 py-1 ring-1 ring-black/10 shadow-sm">
      <Image
        src="/bankerai-logo-concept-v1.png"
        alt="BankerAI"
        width={287}
        height={100}
        priority={priority}
        sizes={size === "footer" ? "104px" : "92px"}
        className={`${imageSize} w-auto object-contain`}
      />
    </span>
  );
}
