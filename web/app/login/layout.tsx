import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Log in or sign up",
  description: "Access BankerAI with a magic link sent to your email, or with your email and password.",
  alternates: { canonical: "/login" },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
