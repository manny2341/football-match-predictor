import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Help Centre",
  description: "How BankerAI picks, plans, billing and support work.",
};

export default function HelpLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
