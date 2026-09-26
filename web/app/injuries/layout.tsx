import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "EPL Injuries & Suspensions",
  description:
    "Current Premier League player availability reported by the Fantasy Premier League feed.",
  alternates: { canonical: "/injuries" },
};

export default function InjuriesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
