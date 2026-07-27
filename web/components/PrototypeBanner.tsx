"use client";

import { useEffect, useState } from "react";
import { isPrototypeMode } from "@/lib/api";

/**
 * Shows a small banner at the top of the page if the FastAPI backend didn't
 * respond to the initial health-check. We re-verify once after ~20s so a
 * transient slow response doesn't leave a scary "offline" banner stuck for
 * the whole session. Once the API confirms up, the banner disappears.
 */
export function PrototypeBanner() {
  const [showing, setShowing] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const check = async () => {
      const stillDown = await isPrototypeMode();
      if (cancelled) return;
      setShowing(stillDown);
      // If we're showing the banner, re-poll every 20s so it clears itself
      // the moment the API comes back — no need for a hard reload.
      if (stillDown) timer = setTimeout(check, 20_000);
    };

    check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!showing) return null;

  return (
    <div className="bg-gold/15 border-b border-gold/40 text-gold text-xs text-center py-2 px-4">
      <span className="inline-block w-2 h-2 rounded-full bg-gold/70 animate-pulse mr-1.5 align-middle" aria-hidden="true" />
      Warming up the model… showing cached picks while the live service catches up.
    </div>
  );
}
