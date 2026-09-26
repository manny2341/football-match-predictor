"use client";

import { Siren } from "lucide-react";
/**
 * Self-contained "Audit slip" button — owns its own modal state so
 * accumulator/Mega slip cards can drop one component in without wiring
 * modal open/close plumbing.
 */
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";

/** Loaded on open, not on page load — the audit modal is behind a click and
 *  pulls the same heavy chunks as the coach. */
const SlipAuditModal = dynamic(
  () => import("./SlipAuditModal").then((m) => m.SlipAuditModal),
  { ssr: false },
);
import type { Pick } from "@/lib/api";

interface SlipAuditButtonProps {
  legs: Pick[];
  totalOdds: number;
  stake: number;
  /** Optional style — "compact" fits inside a slip card's action row. */
  variant?: "compact" | "full";
}

export function SlipAuditButton({ legs, totalOdds, stake, variant = "compact" }: SlipAuditButtonProps) {
  const [open, setOpen] = useState(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (!wasOpenRef.current) return;
    wasOpenRef.current = false;
    const frame = requestAnimationFrame(() => launcherRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        onClick={() => setOpen(true)}
        className={
          variant === "compact"
            ? "min-h-11 bg-surface-base border border-danger/40 text-danger hover:bg-danger/10 px-4 rounded-md text-body-sm font-semibold transition-colors"
            : "min-h-11 bg-danger text-white font-bold px-4 rounded-md text-body-sm hover:brightness-110 transition-all"
        }
      >
        <Siren size={16} strokeWidth={2} aria-hidden="true" /> Audit slip
      </button>
      <SlipAuditModal
        open={open}
        onClose={() => setOpen(false)}
        legs={legs}
        totalOdds={totalOdds}
        stake={stake}
      />
    </>
  );
}
