import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Admin Monitor",
  description: "Owner-only operational monitoring for BankerAI.",
  robots: { index: false, follow: false, noarchive: true },
};

export default function OpsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
