import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Log in or sign up",
  description: "Access BankerAI securely with a one-time code sent to your email.",
  alternates: { canonical: "/login" },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
