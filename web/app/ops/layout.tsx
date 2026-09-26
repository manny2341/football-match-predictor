import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Maintenance",
  robots: { index: false, follow: false, noarchive: true },
};

export default function OpsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
