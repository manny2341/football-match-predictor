import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Accumulator Builder",
  description: "Build correlation-adjusted football accumulator slips and see the modelled chance that every leg lands.",
  // Hand-off links add ?ctx=1&…; every variant is this page.
  alternates: { canonical: "/accumulator" },
};

export default function AccumulatorLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return children;
}
