import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Ask the Coach",
  description: "Ask BankerAI for a slip at your target odds, the real chance of a rollover, or a check on a match, grounded in team form and head-to-head history.",
};

export default function CoachLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
