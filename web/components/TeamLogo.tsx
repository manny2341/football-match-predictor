"use client";

import { useState } from "react";
import { logoUrl, teamInitials } from "@/lib/logos";

export function TeamLogo({
  team,
  size = 32,
}: {
  team: string;
  size?: number;
}) {
  const url = logoUrl(team);
  const [errored, setErrored] = useState(false);

  if (!url || errored) {
    // Monochrome tile, not a coloured one.
    //
    // White initials sat on a 10-hue palette that measured 1.97:1 on the lime
    // and 2.14:1 on the amber — nowhere near AA. It was a rare fallback until
    // the unlicensed crests were removed, at which point it started rendering
    // on every card and became the product's second-largest contrast failure.
    //
    // Neutral surface + foreground token reads 11.9:1 in dark and 14.4:1 in
    // light, is theme-aware for free, and is closer to the restrained
    // reference direction than seven arbitrary hues ever was.
    return (
      <div
        className="rounded-full grid place-items-center font-semibold shrink-0
                   bg-ds-hover text-ds-fg border border-ds-border select-none"
        style={{
          width: size,
          height: size,
          fontSize: Math.max(10, size * 0.34),
        }}
        role="img"
        aria-label={team}
      >
        <span aria-hidden="true">{teamInitials(team)}</span>
      </div>
    );
  }
  return (
    <img
      src={url}
      alt={team}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setErrored(true)}
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  );
}
