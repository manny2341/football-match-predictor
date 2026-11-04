"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ClipboardList, Copy, Layers3, Share2, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui";
import { parsePickDate } from "@/lib/api";
import { formatFixtureDate } from "@/lib/format";
import { toast } from "@/lib/toast";
import { useSheet } from "@/lib/useSheet";
import {
  clearSlip,
  onSlipNote,
  readSlip,
  removeSlipLeg,
  restoreSlip,
  setSlipLegOdds,
  slipLegLabel,
  slipTotals,
  useSlip,
  type SlipLeg,
} from "@/lib/predictorSlip";

function parseOdds(text: string): number | null {
  const odds = Number(text);
  return text !== "" && Number.isFinite(odds) && odds > 1 && odds <= 10_000 ? odds : null;
}

/** AI Picks carry the match date only, which reads as midnight. Calling that
 *  "Kicked off" all day is wrong, so a date-only leg counts as started only
 *  once its day is over, the same rule the picks list uses. */
function hasStarted(iso: string): boolean {
  const { t, dateOnly } = parsePickDate(iso);
  if (isNaN(t)) return false;
  return (dateOnly ? t + 24 * 3600_000 : t) <= Date.now();
}

/**
 * The user's own slip, built on the match predictor and AI Picks: a bar that
 * stays on screen while they move between matches, opening into a sheet with
 * every leg.
 * Sits beside the WhatsApp button on phones and above the tab bar.
 */
export function SlipTray() {
  // Portalled to <body>: the predictor sits inside frosted-glass panels whose
  // backdrop-filter makes `position: fixed` resolve against the panel, which
  // parked the bar at the panel's foot and the sheet under the tab bar.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? createPortal(<SlipTrayContent />, document.body) : null;
}

function SlipTrayContent(): ReactNode {
  const legs = useSlip();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onSlipNote((message) => {
      setNote(message);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setNote(null), 4000);
    });
    return () => { stop(); if (timer) clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (legs.length === 0) setOpen(false);
  }, [legs.length]);

  const closeSheet = () => { setOpen(false); setCopyError(null); barRef.current?.focus(); };
  // Escape, the back gesture, swipe-down and interruptible motion.
  const sheet = useSheet(open, closeSheet);

  if (legs.length === 0) {
    // Keep the live region mounted so a "slip is full / blocked" note is still read.
    return <div className="sr-only" role="status" aria-live="polite">{note}</div>;
  }

  const totals = slipTotals(legs);
  const shareText = [
    "My football slip (legs I chose myself on BankerAI):",
    ...legs.map((leg, index) =>
      `${index + 1}. ${leg.home} v ${leg.away} · ${slipLegLabel(leg)}${leg.bookmakerOdds ? ` @ ${leg.bookmakerOdds.toFixed(2)}` : ""}`),
    totals.bookmakerOdds != null ? `Total odds ${totals.bookmakerOdds.toFixed(2)}` : "",
    "Built on BankerAI: https://bankerai.ng · 18+ · Bet responsibly",
  ].filter(Boolean).join("\n");

  // Clearing happens at once and the toast offers to put every leg back,
  // rather than a second "are you sure" tap in front of the action.
  function clearWithUndo() {
    const before = readSlip();
    clearSlip();
    toast({
      message: `Cleared ${before.length} ${before.length === 1 ? "leg" : "legs"} from your slip`,
      action: { label: "Undo", run: () => restoreSlip(before) },
    });
  }

  async function copySlip() {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      setCopyError(null);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError("Your browser blocked copying. Use Share on WhatsApp instead.");
    }
  }

  return (
    <>
      <div
        className="fixed z-[36] left-3 right-[76px] bottom-[calc(72px+env(safe-area-inset-bottom,0px))] md:left-1/2 md:right-auto md:bottom-6 md:w-[26rem] md:-translate-x-1/2"
      >
        <p role="status" aria-live="polite"
           className={note
             ? "mb-2 rounded-ds-md border border-ds-border-strong bg-ds-raised px-3 py-2 text-ds-xs text-ds-fg shadow-ds-card"
             : "sr-only"}>
          {note}
        </p>
        <button
          ref={barRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-ds-lg border border-ds-accent bg-ds-raised px-4 text-left shadow-ds-card transition-colors hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent"
        >
          <span className="flex min-w-0 items-center gap-2 text-ds-sm font-semibold text-ds-fg">
            <Layers3 size={16} aria-hidden="true" className="shrink-0 text-ds-accent" />
            <span className="truncate">Your slip · {legs.length} {legs.length === 1 ? "leg" : "legs"}</span>
          </span>
          <span className="shrink-0 text-ds-xs tabular-nums text-ds-muted">
            {totals.bookmakerOdds != null
              ? <>Odds <b className="text-ds-fg">{totals.bookmakerOdds.toFixed(2)}</b></>
              : <>Fair <b className="text-ds-fg">{totals.fairOdds.toFixed(2)}</b></>}
          </span>
        </button>
      </div>

      {sheet.mounted && (
        <div className="fixed inset-0 z-[45] grid place-items-end md:place-items-center"
             onClick={closeSheet}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" style={sheet.backdropStyle} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onClick={(event) => event.stopPropagation()}
            style={sheet.sheetStyle}
            className="relative flex max-h-[88vh] w-full flex-col rounded-t-ds-xl border border-ds-border-strong bg-ds-bg shadow-2xl md:max-w-lg md:rounded-ds-xl"
          >
            <div className="shrink-0 cursor-grab touch-none select-none pb-1 pt-3 active:cursor-grabbing md:hidden"
                 aria-hidden="true" {...sheet.grip}>
              <div className="mx-auto h-1.5 w-12 rounded-full bg-ds-border-strong" />
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-ds-border p-4">
              <div>
                <h2 id={titleId} className="text-ds-base font-semibold text-ds-fg">Your slip</h2>
                <p className="mt-1 text-ds-xs text-ds-subtle">
                  Your own selection, one leg per match. The slip as a whole is not a BankerAI pick and is not counted in the Track Record.
                </p>
              </div>
              <button ref={closeRef} type="button" onClick={closeSheet} aria-label="Close slip"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-ds-md text-ds-muted hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <ol className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4">
              {legs.map((leg) => <LegRow key={leg.matchKey} leg={leg} />)}
            </ol>

            <div className="space-y-3 border-t border-ds-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
              <dl className="grid grid-cols-3 gap-2 text-ds-xs tabular-nums">
                <div>
                  <dt className="text-ds-subtle">Model chance</dt>
                  <dd className="text-ds-sm font-semibold text-ds-fg">{(totals.chance * 100).toFixed(totals.chance < 0.1 ? 1 : 0)}%</dd>
                </div>
                <div>
                  <dt className="text-ds-subtle">Fair odds</dt>
                  <dd className="text-ds-sm font-semibold text-ds-fg">{totals.fairOdds.toFixed(2)}</dd>
                </div>
                <div>
                  <dt className="text-ds-subtle">Your odds</dt>
                  <dd className="text-ds-sm font-semibold text-ds-fg">
                    {totals.bookmakerOdds != null ? totals.bookmakerOdds.toFixed(2) : `${totals.priced}/${totals.legs} priced`}
                  </dd>
                </div>
              </dl>
              <p className="text-ds-xs text-ds-subtle">
                Combined chance multiplies the legs, treating the matches as independent. It is an
                estimate, not a guarantee, and every extra leg lowers it.
              </p>
              {copyError && <p role="alert" className="text-ds-xs text-danger">{copyError}</p>}
              <p className="sr-only" role="status" aria-live="polite">{copied ? "Slip copied" : ""}</p>
              <div className="flex flex-wrap gap-2">
                <Link href="/tracker?slip=1"
                      className="inline-flex min-h-11 items-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-110">
                  <ClipboardList size={16} aria-hidden="true" /> Track this slip
                </Link>
                <button type="button" onClick={copySlip}
                        className="inline-flex min-h-11 items-center gap-2 rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-medium text-ds-fg hover:bg-ds-hover">
                  {copied
                    ? <><Check size={16} aria-hidden="true" className="text-ds-accent" /> Copied</>
                    : <><Copy size={16} aria-hidden="true" /> Copy slip</>}
                </button>
                <a href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noopener noreferrer"
                   className="inline-flex min-h-11 items-center gap-2 rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-medium text-ds-fg hover:bg-ds-hover">
                  <Share2 size={16} aria-hidden="true" /> Share on WhatsApp
                </a>
                <button type="button" onClick={clearWithUndo}
                        className="inline-flex min-h-11 items-center gap-2 rounded-ds-md px-3 text-ds-sm font-medium text-ds-muted hover:bg-ds-hover">
                  <Trash2 size={16} aria-hidden="true" /> Clear slip
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function LegRow({ leg }: { leg: SlipLeg }) {
  const inputId = useId();
  const [text, setText] = useState(leg.bookmakerOdds ? leg.bookmakerOdds.toFixed(2) : "");
  const odds = parseOdds(text);
  const edge = odds != null ? leg.probability - 1 / odds : null;
  const kickoff = leg.date ? formatFixtureDate(leg.date) : null;
  const started = leg.date ? hasStarted(leg.date) : false;

  return (
    <li className="rounded-ds-md border border-ds-border bg-ds-raised p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-ds-xs text-ds-subtle">
            {leg.leagueName || leg.league}{kickoff ? ` · ${kickoff}` : ""}
            {started && <b className="ml-1 text-ds-warn">· Kicked off</b>}
          </div>
          <div className="truncate text-ds-sm font-semibold text-ds-fg">{leg.home} v {leg.away}</div>
          <div className="text-ds-sm text-ds-fg">
            <span className="text-ds-muted">{leg.market}:</span> {leg.selection}
          </div>
          <div className="text-ds-xs tabular-nums text-ds-subtle">
            Model {(leg.probability * 100).toFixed(0)}% · fair {leg.fairOdds.toFixed(2)}
          </div>
        </div>
        <button type="button" onClick={() => {
                  const before = readSlip();
                  removeSlipLeg(leg.matchKey);
                  toast({
                    message: `Removed ${leg.selection} · ${leg.home} v ${leg.away}`,
                    action: { label: "Undo", run: () => restoreSlip(before) },
                  });
                }}
                aria-label={`Remove ${leg.selection}, ${leg.home} v ${leg.away}`}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-ds-md text-ds-muted hover:bg-ds-hover hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-[132px_1fr] items-center gap-2">
        <Input
          id={inputId}
          aria-label={`Bookmaker odds for ${leg.selection}, ${leg.home} v ${leg.away}`}
          type="number"
          inputMode="decimal"
          min={1.01}
          max={10_000}
          step={0.01}
          placeholder="Your odds"
          value={text}
          invalid={text !== "" && odds == null}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            const parsed = parseOdds(next);
            if (parsed != null || next === "") setSlipLegOdds(leg.matchKey, parsed ?? undefined);
          }}
        />
        <div className="text-ds-xs tabular-nums">
          {text === "" && <span className="text-ds-subtle">Optional: your bookmaker&apos;s price</span>}
          {text !== "" && odds == null && <span role="alert" className="text-danger">Enter odds from 1.01 to 10,000.</span>}
          {edge != null && (
            <b className={edge > 0 ? "text-ds-accent" : edge < 0 ? "text-danger" : "text-ds-muted"}>
              {edge > 0 ? "+" : ""}{(edge * 100).toFixed(1)} pt model edge
            </b>
          )}
        </div>
      </div>
    </li>
  );
}
