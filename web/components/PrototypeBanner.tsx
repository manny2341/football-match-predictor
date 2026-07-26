"use client";

import { useEffect, useState } from "react";
import { isPrototypeMode } from "@/lib/api";

/**
 * Shows a small yellow banner at the top of every page IF the FastAPI backend
 * is unreachable. During Vercel prototype phase this will fire; once the API
 * is deployed and NEXT_PUBLIC_API_URL is set, the banner quietly disappears.
 */
export function PrototypeBanner() {
  const [showing, setShowing] = useState<boolean | null>(null);

  useEffect(() => {
    isPrototypeMode().then(setShowing);
  }, []);

  if (!showing) return null;

  return (
    <div className="bg-gold/15 border-b border-gold/40 text-gold text-xs text-center py-2 px-4">
      ⚠️ <b>Live model temporarily offline</b> — showing cached data. Full service back in a few minutes.
    </div>
  );
}
