"use client";

import { useEffect } from "react";

/**
 * Remembers the newest update this reader has opened.
 *
 * Per-device and client-only, in localStorage. A server-side read receipt
 * would mean storing "which announcements this person has seen" against their
 * account — a behavioural record we have no use for, on a page whose whole
 * content is identical for everyone. The cost is that the dot reappears on a
 * second device, which is a fair trade for not keeping the data.
 */
export const UPDATES_SEEN_KEY = "bankerai_updates_seen";

export function MarkUpdatesSeen({ latest }: { latest: string }) {
  useEffect(() => {
    if (!latest) return;
    try {
      localStorage.setItem(UPDATES_SEEN_KEY, latest);
      // Same-tab listeners do not get a storage event, so nudge the nav.
      window.dispatchEvent(new Event("bankerai:updates-seen"));
    } catch { /* private mode — the dot simply stays */ }
  }, [latest]);
  return null;
}
