import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Account",
  description: "Review your BankerAI plan, allowances, billing state and available tools.",
  robots: { index: false, follow: false },
};

export default function AccountLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
