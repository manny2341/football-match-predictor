import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Preferences",
  description: "Personalise the BankerAI picks feed with league, team, market and risk preferences.",
  robots: { index: false, follow: false },
};

export default function SettingsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
