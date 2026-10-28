import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Saved Picks",
  description: "Your private list of BankerAI picks saved from the published slate.",
  robots: { index: false, follow: false },
};

export default function SavedPicksLayout({ children }: { children: React.ReactNode }) {
  return children;
}
