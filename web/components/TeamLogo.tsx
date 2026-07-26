"use client";

import { useState } from "react";
import { logoUrl, teamAccent, teamInitials } from "@/lib/logos";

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
    return (
      <div
        className="rounded-full grid place-items-center font-bold text-white shrink-0"
        style={{
          width: size,
          height: size,
          background: teamAccent(team),
          fontSize: Math.max(10, size * 0.36),
        }}
        aria-label={team}
      >
        {teamInitials(team)}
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
