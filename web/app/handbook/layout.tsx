import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Handbook",
  description:
    "How BankerAI's football model works, how to read its probabilities, and what its predictions cannot do.",
  alternates: { canonical: "/handbook" },
};

export default function HandbookLayout({ children }: { children: React.ReactNode }) {
  return children;
}
