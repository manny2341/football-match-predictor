import type { Metadata } from "next";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import SlipScanClient from "./SlipScanClient";

export const metadata: Metadata = {
  title: "Scan a Bet Slip",
  description: "Upload a supported football bet-slip screenshot, check the extracted legs and see its price-implied combined chance.",
  alternates: { canonical: "/slip-scan" },
};

export default function SlipScanPage() {
  return (
    <CinematicPageShell variant="tracker" maxWidthClassName="max-w-6xl">
      <SlipScanClient />
    </CinematicPageShell>
  );
}
