import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Notifications",
  description:
    "BankerAI's available support contact and the current status of email and push notifications.",
  alternates: { canonical: "/notifications" },
};

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
