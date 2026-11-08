"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Info,
  Layers3,
  LoaderCircle,
  Pencil,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { Button, Input } from "@/components/ui";
import { parsePickDate } from "@/lib/api";
import { formatFixtureDate } from "@/lib/format";
import { toast } from "@/lib/toast";
import { useSheet } from "@/lib/useSheet";
import { decisionHref } from "@/lib/decision";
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
  const [shared, setShared] = useState(false);
  const [clearArmed, setClearArmed] = useState(false);
  const [tracking, setTracking] = useState(false);
  const titleId = useId();
  const descriptionId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const barRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeSheet = () => { setOpen(false); setCopyError(null); setTracking(false); barRef.current?.focus(); };
  // Escape, the back gesture, swipe-down and interruptible motion.
  const sheet = useSheet(open, closeSheet);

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
    if (open && sheet.mounted) closeRef.current?.focus();
  }, [open, sheet.mounted]);

  useEffect(() => {
    if (!clearArmed) return;
    const timer = window.setTimeout(() => setClearArmed(false), 5000);
    return () => window.clearTimeout(timer);
  }, [clearArmed]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", trapFocus);
    return () => dialog.removeEventListener("keydown", trapFocus);
  }, [open, sheet.mounted]);

  if (legs.length === 0 && !sheet.mounted) {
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

  function clearWithUndo() {
    if (!clearArmed) {
      setClearArmed(true);
      return;
    }
    const before = readSlip();
    clearSlip();
    setClearArmed(false);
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
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descriptionId}
            onClick={(event) => event.stopPropagation()}
            style={sheet.sheetStyle}
            className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-ds-xl border border-ds-border-strong bg-ds-bg shadow-2xl md:max-h-[min(88dvh,52rem)] md:max-w-xl md:rounded-ds-xl"
          >
            <div className="shrink-0 cursor-grab touch-none select-none pb-1 pt-3 active:cursor-grabbing md:hidden"
                 aria-hidden="true" {...sheet.grip}>
              <div className="mx-auto h-1.5 w-12 rounded-full bg-ds-border-strong" />
            </div>
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-ds-border px-4 pb-3 pt-2 md:pt-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 id={titleId} className="text-ds-lg font-semibold tracking-[-0.02em] text-ds-fg">Your slip</h2>
                  <span className="rounded-full bg-ds-accent/15 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-ds-accent">
                    {legs.length} {legs.length === 1 ? "selection" : "selections"}
                  </span>
                </div>
                <p id={descriptionId} className="mt-1 max-w-[34rem] text-ds-xs leading-relaxed text-ds-subtle">
                  Your own selection. The slip as a whole is not a BankerAI pick and is not counted in the Track Record.
                </p>
              </div>
              <button ref={closeRef} type="button" onClick={closeSheet} aria-label="Close slip"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-ds-md text-ds-muted hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3 [scrollbar-gutter:stable]">
              {legs.length > 0 ? (
                <>
                  <ol className="space-y-2.5">
                    {legs.map((leg) => <LegRow key={leg.matchKey} leg={leg} onEdit={closeSheet} />)}
                  </ol>
                  <SlipSummary totals={totals} />
                </>
              ) : (
                <div className="grid min-h-72 place-items-center px-4 py-10 text-center">
                  <div>
                    <span className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-ds-border bg-ds-raised text-ds-accent">
                      <Layers3 size={20} aria-hidden="true" />
                    </span>
                    <h3 className="mt-4 text-ds-base font-semibold text-ds-fg">Your slip is empty</h3>
                    <p className="mx-auto mt-1 max-w-xs text-ds-sm leading-relaxed text-ds-subtle">
                      Add one selection from a match. You can return here to compare the combined estimate.
                    </p>
                    <Button className="mt-5" onClick={closeSheet}>Browse matches</Button>
                  </div>
                </div>
              )}
            </div>

            {legs.length > 0 && (
              <div className="shrink-0 border-t border-ds-border bg-ds-bg/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-3 backdrop-blur-md">
                {copyError && <p role="alert" className="mb-2 text-ds-xs text-danger">{copyError}</p>}
                <p className="sr-only" role="status" aria-live="polite">
                  {copied ? "Slip copied" : shared ? "WhatsApp sharing opened" : clearArmed ? "Confirm clearing the slip" : ""}
                </p>
                <Link
                  href="/tracker?slip=1"
                  aria-busy={tracking || undefined}
                  onClick={() => {
                    setTracking(true);
                    window.setTimeout(() => setTracking(false), 3000);
                  }}
                  className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-ds-md border border-transparent bg-ds-accent px-5 text-ds-base font-semibold text-ds-accent-fg transition-[filter] duration-ds hover:brightness-[1.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
                >
                  {tracking
                    ? <LoaderCircle size={18} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                    : <ClipboardList size={18} aria-hidden="true" />}
                  {tracking ? "Opening tracker…" : "Track this slip"}
                </Link>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <Button type="button" size="sm" icon={copied ? Check : Copy} onClick={copySlip}>
                    {copied ? "Copied" : "Copy slip"}
                  </Button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => { setShared(true); window.setTimeout(() => setShared(false), 2000); }}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-ds-sm border border-ds-border-strong px-3 text-ds-xs font-medium text-ds-fg transition-colors duration-ds hover:border-ds-accent hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
                  >
                    {shared ? <Check size={14} aria-hidden="true" /> : <Share2 size={14} aria-hidden="true" />}
                    {shared ? "Opened" : "Share slip"}
                  </a>
                  <Button
                    type="button"
                    size="sm"
                    variant={clearArmed ? "danger" : "ghost"}
                    icon={Trash2}
                    onClick={clearWithUndo}
                  >
                    {clearArmed ? "Confirm" : "Clear slip"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function LegRow({ leg, onEdit }: { leg: SlipLeg; onEdit: () => void }) {
  const inputId = useId();
  const [text, setText] = useState(leg.bookmakerOdds ? leg.bookmakerOdds.toFixed(2) : "");
  const odds = parseOdds(text);
  const edge = odds != null ? leg.probability - 1 / odds : null;
  const kickoff = leg.date ? formatFixtureDate(leg.date) : null;
  const started = leg.date ? hasStarted(leg.date) : false;

  const chance = Math.round(leg.probability * 100);
  const editHref = decisionHref("/predict", {
    league: leg.league,
    leagueName: leg.leagueName,
    date: leg.date,
    home: leg.home,
    away: leg.away,
    market: leg.market,
    selection: leg.selection,
    probability: leg.probability,
    fairOdds: leg.fairOdds,
    bookmakerOdds: leg.bookmakerOdds,
    source: "predictor",
  });

  return (
    <li className="rounded-ds-lg border border-ds-border bg-ds-raised px-3 py-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[11px] font-medium text-ds-subtle">
            {leg.leagueName || leg.league}{kickoff ? ` · ${kickoff}` : ""}
            {started && <b className="ml-1 text-ds-warn">· Kicked off</b>}
          </div>
          <div className="mt-0.5 truncate text-ds-base font-semibold tracking-[-0.015em] text-ds-fg">{leg.home} v {leg.away}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!started && (
            <Link
              href={editHref}
              onClick={onEdit}
              aria-label={`Change selection for ${leg.home} v ${leg.away}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-ds-md px-2.5 text-ds-xs font-medium text-ds-muted hover:bg-ds-hover hover:text-ds-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent"
            >
              <Pencil size={14} aria-hidden="true" /> Change
            </Link>
          )}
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
      </div>
      <div className="mt-2.5 rounded-ds-md bg-ds-inset px-3 py-2.5">
        <p className="text-[11px] text-ds-subtle">{leg.market}</p>
        <div className="mt-0.5 flex items-end justify-between gap-3">
          <p className="min-w-0 text-ds-sm font-medium text-ds-fg">{leg.selection}</p>
          <div className="flex shrink-0 items-baseline gap-2 tabular-nums">
            <strong className="text-ds-base text-ds-accent">{chance}%</strong>
            <span className="text-ds-xs text-ds-subtle">Fair {leg.fairOdds.toFixed(2)}</span>
          </div>
        </div>
        <div
          className="mt-2 h-1 overflow-hidden rounded-full bg-ds-border"
          role="progressbar"
          aria-label={`Estimated chance for ${leg.selection}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={chance}
        >
          <div className="h-full rounded-full bg-ds-accent" style={{ width: `${chance}%` }} />
        </div>
      </div>
      <div className="mt-2.5 grid grid-cols-[minmax(0,1fr)_7rem] items-end gap-3">
        <div className="min-w-0 pb-1 text-ds-xs leading-relaxed tabular-nums">
          {text === "" && <span className="text-ds-subtle">Optional. Enter the price shown by your bookmaker.</span>}
          {text !== "" && odds == null && <span id={`${inputId}-error`} role="alert" className="text-danger">Use a decimal price from 1.01 to 10,000.</span>}
          {edge != null && (
            <b className={edge > 0 ? "text-ds-accent" : edge < 0 ? "text-danger" : "text-ds-muted"}>
              {edge > 0 ? "+" : ""}{(edge * 100).toFixed(1)} pt model edge
            </b>
          )}
        </div>
        <label htmlFor={inputId} className="block text-[11px] font-medium text-ds-muted">
          Bookmaker odds
          <Input
            id={inputId}
            aria-describedby={text !== "" && odds == null ? `${inputId}-error` : undefined}
            type="number"
            inputMode="decimal"
            min={1.01}
            max={10_000}
            step={0.01}
            placeholder="e.g. 1.85"
            value={text}
            invalid={text !== "" && odds == null}
            className="mt-1 text-right tabular-nums"
            onChange={(event) => {
              const next = event.target.value;
              setText(next);
              const parsed = parseOdds(next);
              if (parsed != null || next === "") setSlipLegOdds(leg.matchKey, parsed ?? undefined);
            }}
          />
        </label>
      </div>
    </li>
  );
}

function SlipSummary({ totals }: { totals: ReturnType<typeof slipTotals> }) {
  const chanceText = `${(totals.chance * 100).toFixed(totals.chance < 0.1 ? 1 : 0)}%`;
  const chanceWidth = Math.max(1, Math.min(100, totals.chance * 100));

  return (
    <section aria-labelledby="slip-summary-title" className="mt-3 rounded-ds-lg border border-ds-border bg-ds-inset p-3">
      <div className="flex items-center justify-between gap-3">
        <h3 id="slip-summary-title" className="text-ds-sm font-semibold text-ds-fg">Combined estimate</h3>
        <span className="text-[11px] text-ds-subtle">{totals.legs} independent {totals.legs === 1 ? "match" : "matches"}</span>
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-1.5 tabular-nums">
        <Metric label="Model chance" value={chanceText} help="The product of the estimated chance for every selection." />
        <Metric label="Fair odds" value={totals.fairOdds.toFixed(2)} help="Model-implied decimal odds before a bookmaker margin." />
        <Metric
          label="Bookmaker odds"
          value={totals.bookmakerOdds != null ? totals.bookmakerOdds.toFixed(2) : `${totals.priced}/${totals.legs}`}
          suffix={totals.bookmakerOdds == null ? "priced" : undefined}
          help="The combined price after every bookmaker odds field is filled."
        />
      </dl>
      <div
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ds-border"
        role="progressbar"
        aria-label="Combined model chance"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(totals.chance * 100)}
      >
        <div className="h-full rounded-full bg-ds-accent" style={{ width: `${chanceWidth}%` }} />
      </div>
      <details className="group/explain mt-2 border-t border-ds-border pt-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-ds-xs font-medium text-ds-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 [&::-webkit-details-marker]:hidden">
          How this estimate works
          <ChevronDown size={15} aria-hidden="true" className="transition-transform duration-ds group-open/explain:rotate-180 motion-reduce:transition-none" />
        </summary>
        <p className="pb-1 text-ds-xs leading-relaxed text-ds-subtle">
          Combined chance multiplies each selection&apos;s estimated probability, treating the matches as independent. It is an estimate, not a promise. Adding another match usually lowers the combined chance.
        </p>
      </details>
    </section>
  );
}

function Metric({ label, value, suffix, help }: { label: string; value: string; suffix?: string; help: string }) {
  return (
    <div className="min-w-0 rounded-ds-md border border-ds-border bg-ds-raised p-2.5">
      <dt className="flex items-center gap-1 text-[10px] leading-tight text-ds-subtle">
        <span className="truncate">{label}</span>
        <abbr
          title={help}
          aria-label={`${label}: ${help}`}
          className="shrink-0 cursor-help text-ds-muted no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
          tabIndex={0}
        >
          <Info size={12} aria-hidden="true" />
        </abbr>
      </dt>
      <dd className="mt-1 truncate text-ds-base font-semibold text-ds-fg">
        {value}{suffix && <span className="ml-1 text-[10px] font-normal text-ds-subtle">{suffix}</span>}
      </dd>
    </div>
  );
}
