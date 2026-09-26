import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Subscription",
  robots: { index: false, follow: false, noarchive: true },
};

export default function SubscribeLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
