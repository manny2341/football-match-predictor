"use client";

import { useEffect, useState } from "react";
import { LAGOS_ZONE, formatKickoff, parseKickoff, type KickoffShow } from "@/lib/kickoffTime";

/**
 * A kick-off time in the reader's own time zone.
 *
 * The server (and the first client render, so hydration matches) writes the
 * Lagos time labelled "WAT". After mount the browser's zone replaces it, so a
 * reader in Accra sees GMT, Nairobi EAT, Johannesburg SAST. A crawler or a
 * reader without JavaScript keeps the labelled Lagos time, which is correct.
 *
 * zoneLabel={false} is for tight rows: the label is dropped and a time that
 * falls on another day than in Lagos gets a "+1" / "-1" marker instead.
 */
export function KickoffTime({
  value,
  precision,
  show = "time",
  zoneLabel = true,
  fallback = "Kick-off time to be confirmed",
  className,
}: {
  value: string | number | null | undefined;
  precision?: "date" | "datetime";
  show?: KickoffShow;
  zoneLabel?: boolean;
  fallback?: string;
  className?: string;
}) {
  const [zone, setZone] = useState(LAGOS_ZONE);

  useEffect(() => {
    try {
      const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (local) setZone(local);
    } catch {
      // Keep Lagos time: it is labelled, so it is never silently wrong.
    }
  }, []);

  let result: ReturnType<typeof formatKickoff>;
  try {
    result = formatKickoff({ value, precision }, { show, zone, zoneLabel });
  } catch {
    result = formatKickoff({ value, precision }, { show, zone: LAGOS_ZONE, zoneLabel });
  }
  if (!result.text) return <span className={className}>{fallback}</span>;

  const lagos = zone === LAGOS_ZONE ? null : formatKickoff({ value, precision }, { show, zone: LAGOS_ZONE }).text;
  // The exact instant for machines; a bare calendar date when only the day is known.
  const parsed = parseKickoff({ value, precision });
  const iso = !parsed ? undefined
    : parsed.dateOnly ? new Date(parsed.t).toISOString().slice(0, 10)
    : new Date(parsed.t).toISOString();

  return (
    <time
      dateTime={iso}
      className={className}
      title={lagos ? `${lagos} in Lagos` : undefined}
      suppressHydrationWarning
    >
      {result.text}
      {!zoneLabel && result.dayShift !== 0 && (
        <sup className="ml-0.5 text-[9px]" aria-label={result.dayShift > 0 ? "next day" : "previous day"}>
          {result.dayShift > 0 ? `+${result.dayShift}` : result.dayShift}
        </sup>
      )}
    </time>
  );
}
