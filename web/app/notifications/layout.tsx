import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Notifications",
  description:
    "Choose optional BankerAI weekly record and favourite-match email reminders.",
  alternates: { canonical: "/notifications" },
};

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
