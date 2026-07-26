"use client";

import { useEffect } from "react";
import { readRefFromURL } from "@/lib/referrals";

/**
 * Silently reads `?ref=CODE` from the URL on mount and persists it via
 * `readRefFromURL`. Renders nothing. Mounted once in the root layout so
 * the referrer sticks regardless of which page the user landed on first.
 */
export function ReferralTracker() {
  useEffect(() => { readRefFromURL(); }, []);
  return null;
}
