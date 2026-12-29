"use client";

import { Bot, Gem, Lightbulb, Siren } from "lucide-react";
/**
 * Slip Danger Radar — audit modal.
 *
 * Two layers stacked:
 *   1. Instant rules-based badges (from lib/slipAudit.ts) — zero server calls.
 *   2. Streaming AI narration from /api/audit — kicks off on modal open.
 *
 * Emits an `onDropLegs(indices)` callback so the parent slip card can
 * mutate its state in place when the user accepts the drop suggestion.
 */
import { useEffect, useState, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import Link from "next/link";
import { auditSlip, dangerColor, type SlipAudit, type LegAudit } from "@/lib/slipAudit";
import { useSession } from "@/lib/useSession";
import type { Pick } from "@/lib/api";
import { displayPickTerms } from "@/lib/pickLabel";

interface SlipAuditModalProps {
  open: boolean;
  onClose: () => void;
  legs: Pick[];
  totalOdds: number;
  stake: number;
  /** Called with 0-based leg indices when user accepts the drop suggestion. */
  onDropLegs?: (indices: number[]) => void;
}

export function SlipAuditModal({ open, onClose, legs, totalOdds, stake, onDropLegs }: SlipAuditModalProps) {
  const { user } = useSession();
  const [aiRequested, setAiRequested] = useState(false);
  const initialisedRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Recompute the deterministic audit whenever legs change.
  const audit: SlipAudit = useMemo(() => auditSlip(legs), [legs]);

  // A sheet that visually blocks the page must also behave as a modal for
  // keyboard and screen-reader users: announce it, move focus inside, keep
  // focus inside, and support Escape.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  // AI narration via useChat. We only kick it off once the user asks for it
  // (avoids burning tokens on every modal open).
  const transport = useMemo(() => new DefaultChatTransport({
    api: "/api/audit",
    body: () => ({ audit, userEmail: user?.email }),
  }), [audit, user?.email]);

  const { messages, sendMessage, status, error } = useChat({ transport });

  function requestAi() {
    if (aiRequested) return;
    setAiRequested(true);
    // Any non-empty prompt triggers the request; server ignores messages
    // and only uses the audit body param.
    sendMessage({ text: "Audit this slip." });
  }

  // Reset AI state when the slip changes (different set of legs).
  useEffect(() => {
    if (!open) return;
    if (initialisedRef.current) {
      setAiRequested(false);
    }
    initialisedRef.current = true;
  }, [legs, open]);

  if (!open) return null;

  const aiText = messages
    .filter((m) => m.role === "assistant")
    .flatMap((m) => m.parts.filter((p) => p.type === "text"))
    .map((p) => (p as { text: string }).text)
    .join("\n\n");

  const aiBusy = status === "streaming" || status === "submitted";
  const tierBlocked = error && String(error.message).toLowerCase().includes("tier_required");
  const verdictColor = dangerColor(audit.verdict);

  // Into <body>: the accumulator's glass panel has a backdrop-filter, which
  // makes `position: fixed` resolve against the panel, so on a phone this
  // window opened thousands of pixels off the screen.
  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="slip-audit-title"
        className="w-full max-w-2xl bg-surface-raised rounded-t-2xl sm:rounded-2xl border border-outline-strong shadow-card-hover max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-outline-subtle">
          <div>
            <h2 id="slip-audit-title" className="text-caption text-danger font-bold tracking-widest uppercase"><Siren size={16} strokeWidth={2} aria-hidden="true" /> SLIP DANGER RADAR</h2>
            <div className={`font-display font-bold text-h2 mt-1 flex items-center gap-2`}>
              <span className={`text-caption border px-2 py-0.5 rounded-full font-bold ${verdictColor.badge}`}>
                {verdictColor.icon} {verdictColor.label}
              </span>
              <span className="text-ink-primary text-body">{audit.verdict_summary}</span>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink-tertiary hover:bg-surface-hover hover:text-ink-primary text-2xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {/* Body — scrollable */}
        <div className="overflow-y-auto flex-1 px-4 py-4 space-y-4">
          {/* Slip summary chips */}
          <div className="flex flex-wrap gap-2">
            <SummaryChip label="Legs" value={legs.length.toString()} />
            <SummaryChip label="Total odds" value={totalOdds.toFixed(2)} />
            <SummaryChip label="Correlation shave" value={`${Math.round(audit.correlation_penalty * 100)}%`} />
            <SummaryChip label="Potential win" value={`₦${Math.round(totalOdds * stake).toLocaleString("en-NG")}`} highlight />
          </div>

          {/* Per-leg badges */}
          <section>
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-2">Per-leg risk</div>
            <div className="space-y-2">
              {audit.legs.map((la) => {
                const c = dangerColor(la.level);
                return (
                  <div key={la.index} className={`bg-surface-base border-l-4 ${c.border} rounded-md p-3 flex gap-3`}>
                    <div className="text-ink-tertiary text-caption w-6 tabular-nums shrink-0 pt-0.5">{la.index + 1}.</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm">{la.leg.flag}</span>
                        <span className="text-caption text-ink-tertiary truncate">{la.leg.home} vs {la.leg.away}</span>
                        <span className={`text-[10px] uppercase tracking-widest border px-1 py-0.5 rounded-full font-bold ${c.badge}`}>
                          {c.icon} {c.label}
                        </span>
                      </div>
                      <div className="text-body-sm font-semibold text-ink-primary mt-0.5">
                        {displayPickTerms(la.leg).selection}
                        <span className="text-ink-tertiary font-normal ml-2 text-caption">
                          @ {la.leg.fair_odds.toFixed(2)} · {Math.round(la.leg.pick_prob * 100)}%
                        </span>
                      </div>
                      {la.reasons.length > 0 && (
                        <ul className="mt-2 space-y-0.5">
                          {la.reasons.map((r, i) => (
                            <li key={i} className="text-caption text-ink-secondary flex gap-2">
                              <span className="text-ink-tertiary">·</span> {r}
                            </li>
                          ))}
                        </ul>
                      )}
                      {la.level !== "safe" && <AskCoachWhyLink audit={la} onNavigate={onClose} />}
                    </div>
                    <div className="text-ink-tertiary text-caption tabular-nums shrink-0 pt-0.5">
                      {la.score}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Drop suggestion */}
          {audit.drop_suggestions && (
            <section className="bg-gradient-to-br from-ng-green/10 to-ng-green/5 border border-ng-green/40 rounded-lg p-4">
              <div className="text-caption text-ds-accent uppercase tracking-widest font-bold mb-1"><Lightbulb size={16} strokeWidth={2} aria-hidden="true" /> SUGGESTED FIX</div>
              <div className="text-ink-primary text-body-sm mb-2 leading-relaxed">
                Drop {audit.drop_suggestions.indices.length} leg{audit.drop_suggestions.indices.length === 1 ? "" : "s"}
                {" "}
                (
                {audit.drop_suggestions.indices.map((i) => `#${i + 1}`).join(", ")}
                ) → new slip: <b>{audit.drop_suggestions.new_leg_count} legs</b> at <b>{audit.drop_suggestions.new_total_odds.toFixed(2)}</b> odds
                {" · "}
                <b>{audit.drop_suggestions.improved_prob_pct}%</b> hit chance
              </div>
              {onDropLegs && (
                <button
                  type="button"
                  onClick={() => {
                    onDropLegs(audit.drop_suggestions!.indices);
                    onClose();
                  }}
                  className="min-h-11 bg-gradient-brand text-white font-semibold px-4 rounded-md text-body-sm shadow-glow-brand hover:brightness-110 transition-all"
                >
                  Apply drop
                </button>
              )}
            </section>
          )}

          {/* AI narration section */}
          <section className="border-t border-outline-subtle pt-4">
            <div className="flex items-center justify-between mb-2">
              <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold"><Bot size={16} strokeWidth={2} aria-hidden="true" /> The Coach explains</div>
              {!aiRequested && !aiBusy && (
                <button
                  type="button"
                  onClick={requestAi}
                  className="min-h-11 text-caption bg-gradient-brand text-white font-semibold px-3 rounded-md hover:brightness-110 transition-all"
                >
                  Get AI take
                </button>
              )}
            </div>

            {aiBusy && (
              <div className="flex items-center gap-2 text-ink-tertiary text-body-sm">
                <span className="inline-flex gap-1">
                  <span className="w-1.5 h-1.5 bg-ng-green rounded-full animate-pulse" />
                  <span className="w-1.5 h-1.5 bg-ng-green rounded-full animate-pulse [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 bg-ng-green rounded-full animate-pulse [animation-delay:300ms]" />
                </span>
                Analysing…
              </div>
            )}

            {aiText && (
              <div className="bg-surface-base border border-outline-subtle rounded-lg p-3 text-body-sm text-ink-primary leading-relaxed whitespace-pre-wrap">
                {aiText}
              </div>
            )}

            {!aiRequested && !aiBusy && !aiText && (
              <div className="text-caption text-ink-tertiary italic">
                Tap &ldquo;Get AI take&rdquo; for a plain-English breakdown and drop rationale.
              </div>
            )}

            {tierBlocked && (
              <div className="bg-gradient-to-br from-gold/15 to-gold/5 border border-gold/40 rounded-lg p-3 mt-2 space-y-2">
                <div className="text-ds-warn font-bold text-body-sm"><Gem size={16} strokeWidth={2} aria-hidden="true" /> AI audit is a Silver+ perk</div>
                <div className="text-ink-secondary text-caption">
                  The rules-based scorer above works for everyone. AI narration + drop rationale needs a paid tier.
                </div>
                <Link
                  href="/pricing"
                  className="inline-flex min-h-11 items-center bg-gradient-premium text-surface-base font-bold px-3 rounded-md text-caption hover:brightness-110"
                >
                  See plans
                </Link>
              </div>
            )}

            {error && !tierBlocked && (
              <div className="text-danger text-caption bg-danger/10 border border-danger/30 rounded-md px-3 py-2 mt-2">
                AI narration failed: {error.message}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Deep-links to /coach with the leg's match context + a starter question
 *  pre-filled from the danger reason. Closes the audit modal on click so
 *  the user isn't left with a stale overlay behind the chat. */
function AskCoachWhyLink({ audit, onNavigate }: { audit: LegAudit; onNavigate: () => void }) {
  const params = new URLSearchParams();
  if (audit.leg.league) params.set("league", audit.leg.league);
  if (audit.leg.home)   params.set("home",   audit.leg.home);
  if (audit.leg.away)   params.set("away",   audit.leg.away);
  const reason = audit.reasons[0] || "This leg was flagged as risky";
  const pick = displayPickTerms(audit.leg).selection;
  const q = `The Slip Audit flagged "${pick}" as ${audit.level.toUpperCase()} — reason: "${reason}". Should I trust it? Use the form and H2H tools before deciding.`;
  params.set("q", q);

  return (
    <Link
      href={`/coach?${params.toString()}`}
      onClick={onNavigate}
      className="mt-2 inline-flex min-h-11 items-center gap-1 text-caption text-ds-accent hover:text-ds-accent font-semibold hover:underline"
    >
      <Bot size={16} strokeWidth={2} aria-hidden="true" /> Ask Coach why? →
    </Link>
  );
}

function SummaryChip({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="bg-surface-base border border-outline-subtle rounded-md px-3 py-2">
      <div className="text-[10px] text-ink-tertiary uppercase tracking-widest">{label}</div>
      <div className={`text-body-sm font-bold tabular-nums ${highlight ? "text-ds-accent" : "text-ink-primary"}`}>{value}</div>
    </div>
  );
}
