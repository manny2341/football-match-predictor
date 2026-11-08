import type { Metadata } from "next";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import StandingsClient from "./StandingsClient";

export const metadata: Metadata = {
  title: "League Tables",
  description: "Compare current football league positions, points, goal difference and recent form.",
  alternates: { canonical: "/standings" },
};

export default function StandingsPage() {
  return (
    <CinematicPageShell variant="performance" maxWidthClassName="max-w-6xl">
      <StandingsClient />
    </CinematicPageShell>
  );
}
