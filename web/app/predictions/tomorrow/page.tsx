import type { Metadata } from "next";
import { DayPredictions, dayMetadata } from "@/components/predictions/DayPredictions";

// Rendered per request like the match pages and hubs; the schedule and
// chances reads underneath are cached for an hour.
export const dynamic = "force-dynamic";

export function generateMetadata(): Promise<Metadata> {
  return dayMetadata("tomorrow");
}

export default async function Page() {
  return DayPredictions({ kind: "tomorrow" });
}
