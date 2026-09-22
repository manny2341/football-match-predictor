"use client";

import { useEffect, useState } from "react";
import { UPDATES_SEEN_KEY } from "@/app/updates/MarkUpdatesSeen";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL
  || "https://bankerai-production.up.railway.app").trim().replace(/\/+$/, "");

let _latest: string | null = null;

/**
 * Is there a product update this device has not opened?
 *
 * Compares the newest published_at against what /updates last recorded in
 * localStorage. Returns false while unknown, so the dot appears when there is
 * genuinely something new rather than flashing on every load.
 *
 * One fetch per tab: several nav surfaces mount this and they should not each
 * hit the API.
 */
export function useUnreadUpdates(): boolean {
  const [unread, setUnread] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const compare = (latest: string) => {
      if (!latest) return;
      let seen = "";
      try { seen = localStorage.getItem(UPDATES_SEEN_KEY) || ""; } catch { /* private mode */ }
      if (!cancelled) setUnread(latest > seen);
    };

    if (_latest) {
      compare(_latest);
    } else {
      fetch(`${API_BASE}/announcements?limit=1`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const latest = d?.updates?.[0]?.published_at || "";
          _latest = latest;
          compare(latest);
        })
        .catch(() => { /* no dot rather than a wrong dot */ });
    }

    const onSeen = () => { if (_latest) compare(_latest); };
    window.addEventListener("bankerai:updates-seen", onSeen);
    return () => { cancelled = true; window.removeEventListener("bankerai:updates-seen", onSeen); };
  }, []);

  return unread;
}
