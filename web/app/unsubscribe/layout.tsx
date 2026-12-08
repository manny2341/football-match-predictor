import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Stop offer emails",
  description: "Stop BankerAI plan-offer emails.",
  robots: { index: false, follow: false },
};

export default function UnsubscribeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
