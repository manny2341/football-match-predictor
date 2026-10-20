import type { ReactNode } from "react";
import { CinematicPageShell } from "@/components/CinematicPageShell";

export default function SubscribeTierLayout({ children }: { children: ReactNode }) {
  return (
    <CinematicPageShell variant="conversion" maxWidthClassName="max-w-lg">
      {children}
    </CinematicPageShell>
  );
}
