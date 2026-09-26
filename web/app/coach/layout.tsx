import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Ask the Coach",
  description: "Ask BankerAI about available team form, head-to-head history, and football prediction risk.",
};

export default function CoachLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
