import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create your free account",
  description: "Create a free BankerAI account with your email: a password, or a 6-digit code by email. No card needed.",
  alternates: { canonical: "/signup" },
};

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
