import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Notifications",
  description:
    "Turn on optional BankerAI favourite-match and weekly settled-record email reminders.",
  alternates: { canonical: "/notifications" },
};

export default function NotificationsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
