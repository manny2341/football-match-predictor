import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Personal Bet Tracker",
  description: "Record your own bookmaker odds, stakes, results, profit and loss locally in your browser.",
  robots: { index: false, follow: false },
};

export default function TrackerLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
