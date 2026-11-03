"use client";

import { useEffect } from "react";
import { capturePartnerFromURL } from "@/lib/partnerAttribution";

/** Persist a first-touch partner code before signup or magic-link auth. */
export function PartnerAttributionTracker() {
  useEffect(() => { capturePartnerFromURL(); }, []);
  return null;
}
