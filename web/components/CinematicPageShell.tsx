import type { ReactNode } from "react";
import { CinematicScrollPause } from "./CinematicScrollPause";

type CinematicPageVariant =
  | "home"
  | "picks"
  | "accumulator"
  | "coach"
  | "tracker"
  | "performance"
  | "conversion";

interface CinematicPageShellProps {
  children: ReactNode;
  variant: CinematicPageVariant;
  contentClassName?: string;
  maxWidthClassName?: string;
  /** Seasonal dressing over the variant's own scene. */
  season?: "halloween";
}

/**
 * Shared full-page stadium treatment. The image, light pass and contrast veil
 * stay fixed while the glass content panel scrolls over them.
 */
export function CinematicPageShell({
  children,
  variant,
  contentClassName = "",
  maxWidthClassName = "max-w-5xl",
  season,
}: CinematicPageShellProps) {
  return (
    <div
      className={`cinematic-page-scene cinematic-page-scene--${variant} ${season ? `cinematic-page-scene--${season}` : ""} relative isolate min-h-screen bg-surface-base`}
      data-cinematic-page={variant}
    >
      <div
        className={`cinematic-page-picture cinematic-page-picture--${variant} fixed inset-0 z-0`}
        aria-hidden="true"
      />
      <div
        className={`cinematic-page-atmosphere cinematic-page-atmosphere--${variant} fixed inset-0 z-[1]`}
        aria-hidden="true"
      />
      <div className="cinematic-page-scrim fixed inset-0 z-[2]" aria-hidden="true" />
      <CinematicScrollPause />

      <div className={`relative z-10 mx-auto w-full px-3 py-6 sm:px-4 sm:py-10 ${maxWidthClassName}`}>
        <div
          className={`cinematic-page-panel relative overflow-hidden rounded-3xl border p-4 shadow-card sm:p-6 ${contentClassName}`}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
