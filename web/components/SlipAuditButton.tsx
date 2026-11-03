"use client";

import { ShieldCheck } from "lucide-react";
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
        // Neutral, not danger red: the audit reads a slip, it does not delete
        // one, and red beside Copy and Share looked like the destructive choice.
        className={
          variant === "compact"
            ? "inline-flex min-h-11 items-center gap-1.5 bg-surface-base border border-outline-strong text-ink-primary hover:border-ds-accent px-4 rounded-md text-body-sm font-semibold transition-colors"
            : "inline-flex min-h-11 items-center gap-1.5 border border-outline-strong bg-surface-base text-ink-primary font-semibold px-4 rounded-md text-body-sm hover:border-ds-accent transition-colors"
        }
      >
        <ShieldCheck size={16} strokeWidth={2} aria-hidden="true" /> Audit slip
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
