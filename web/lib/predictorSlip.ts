"use client";

import { useSyncExternalStore } from "react";
import { toast } from "@/lib/toast";
import { markOnboardingStep } from "@/lib/onboarding";
import { fixtureIdentity } from "@/lib/pickIdentity";

/**
 * The user's own slip, built from any market on the match predictor and from
 * the cards on AI Picks.
 *
 * Kept in this browser only and never sent to the API: the combination is the
 * user's own, even when its legs are AI Picks, so it stays out of the published record
 * and the audited accumulator pool. One leg per match, because two legs from
 * the same match (Over 2.5 and GG, say) are correlated and the combined
 * chance below assumes legs are independent.
 */
export interface SlipLeg {
  matchKey: string;
  fixture_id?: string;
  selection_id?: string;
  league: string;
  leagueName?: string;
  date?: string;
  home: string;
  away: string;
  market: string;
  selection: string;
  probability: number;
  fairOdds: number;
  bookmakerOdds?: number;
}

export const MAX_SLIP_LEGS = 20;

/** "Over/Under 2.5: Over" — a selection name like "Yes" or "Over" only makes
 *  sense next to its market. */
export function slipLegLabel(leg: Pick<SlipLeg, "market" | "selection">): string {
  return `${leg.market}: ${leg.selection}`;
}
const KEY = "bankerai_predictor_slip_v1";
const EVENT = "bankerai:slip";
/** Legs this long after kickoff are dropped on read. */
const STALE_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

export function slipMatchKey(
  leg: Pick<SlipLeg, "date" | "league" | "home" | "away"> & Partial<Pick<SlipLeg, "fixture_id">>,
): string {
  return fixtureIdentity(leg);
}

function isLeg(value: unknown): value is SlipLeg {
  if (!value || typeof value !== "object") return false;
  const leg = value as Record<string, unknown>;
  return typeof leg.matchKey === "string"
    && typeof leg.league === "string"
    && typeof leg.home === "string"
    && typeof leg.away === "string"
    && typeof leg.market === "string"
    && typeof leg.selection === "string"
    && typeof leg.probability === "number" && leg.probability > 0 && leg.probability <= 1
    && typeof leg.fairOdds === "number" && leg.fairOdds >= 1
    && (leg.bookmakerOdds === undefined || (typeof leg.bookmakerOdds === "number" && leg.bookmakerOdds > 1));
}

let cachedRaw: string | null | undefined;
let cachedLegs: SlipLeg[] = [];
const EMPTY: SlipLeg[] = [];

export function readSlip(): SlipLeg[] {
  if (typeof window === "undefined") return EMPTY;
  let raw: string | null = null;
  try { raw = localStorage.getItem(KEY); } catch { return EMPTY; }
  if (raw === cachedRaw) return cachedLegs;
  cachedRaw = raw;
  try {
    const parsed: unknown = JSON.parse(raw || "[]");
    const now = Date.now();
    cachedLegs = Array.isArray(parsed)
      ? parsed.filter(isLeg).filter((leg) => {
          const kickoff = leg.date ? Date.parse(leg.date) : NaN;
          return !Number.isFinite(kickoff) || now - kickoff < STALE_AFTER_MS;
        }).slice(0, MAX_SLIP_LEGS)
      : EMPTY;
  } catch {
    cachedLegs = EMPTY;
  }
  return cachedLegs;
}

function writeSlip(legs: SlipLeg[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(legs));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(EVENT));
  return true;
}

export type AddResult =
  | { status: "added" }
  | { status: "replaced"; previous: SlipLeg }
  | { status: "unchanged" }
  | { status: "full" }
  | { status: "unsaved" };

/** Adds a leg, replacing any leg already on the slip for the same match. */
export function addSlipLeg(leg: SlipLeg): AddResult {
  const legs = readSlip();
  const previous = legs.find((row) => row.matchKey === leg.matchKey);
  if (previous && previous.market === leg.market && previous.selection === leg.selection) {
    return { status: "unchanged" };
  }
  if (!previous && legs.length >= MAX_SLIP_LEGS) return { status: "full" };
  const next = previous
    ? legs.map((row) => (row.matchKey === leg.matchKey ? leg : row))
    : [...legs, leg];
  if (!writeSlip(next)) return { status: "unsaved" };
  return previous ? { status: "replaced", previous } : { status: "added" };
}

export function removeSlipLeg(matchKey: string): void {
  writeSlip(readSlip().filter((row) => row.matchKey !== matchKey));
}

export function setSlipLegOdds(matchKey: string, odds: number | undefined): void {
  writeSlip(readSlip().map((row) => (
    row.matchKey === matchKey ? { ...row, bookmakerOdds: odds } : row
  )));
}

export function clearSlip(): void {
  writeSlip([]);
}

/** Puts back a slip exactly as it was, for Undo after a remove or a clear. */
export function restoreSlip(legs: SlipLeg[]): void {
  writeSlip(legs.filter(isLeg).slice(0, MAX_SLIP_LEGS));
}

export interface SlipTotals {
  legs: number;
  /** Product of the legs' model chances: assumes the matches are independent. */
  chance: number;
  fairOdds: number;
  /** Product of the entered prices, or null until every leg has one. */
  bookmakerOdds: number | null;
  priced: number;
}

export function slipTotals(legs: SlipLeg[]): SlipTotals {
  const priced = legs.filter((leg) => leg.bookmakerOdds != null).length;
  return {
    legs: legs.length,
    chance: legs.reduce((total, leg) => total * leg.probability, 1),
    fairOdds: legs.reduce((total, leg) => total * leg.fairOdds, 1),
    bookmakerOdds: legs.length > 0 && priced === legs.length
      ? legs.reduce((total, leg) => total * (leg.bookmakerOdds ?? 1), 1)
      : null,
    priced,
  };
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) onChange(); };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSlip(): SlipLeg[] {
  return useSyncExternalStore(subscribe, readSlip, () => EMPTY);
}

/** A slip as one tracker entry: the tracker logs single bets, so the legs go
 *  in the selection (short form) and the notes (full form). */
export function slipAsTrackerEntry(legs: SlipLeg[]): { selection: string; notes: string; odds: number | null } {
  const totals = slipTotals(legs);
  const short = `${legs.length}-leg slip: ${legs.map((leg) => `${leg.home} v ${leg.away} ${slipLegLabel(leg)}`).join("; ")}`;
  const full = legs
    .map((leg, index) => `${index + 1}. ${leg.home} v ${leg.away}: ${leg.market}, ${leg.selection}${leg.bookmakerOdds ? ` @ ${leg.bookmakerOdds.toFixed(2)}` : ""}`)
    .join("\n");
  const odds = totals.bookmakerOdds != null && totals.bookmakerOdds <= 10_000
    ? Math.round(totals.bookmakerOdds * 100) / 100
    : null;
  return {
    selection: short.length > 160 ? `${short.slice(0, 159)}…` : short,
    notes: full.length > 500 ? `${full.slice(0, 499)}…` : full,
    odds,
  };
}

const NOTE_EVENT = "bankerai:slip-note";

/** Adds a leg and tells the slip tray what happened, so the user gets the
 *  same confirmation wherever on the page they pressed Add. */
export function addToSlip(leg: SlipLeg): AddResult {
  const result = addSlipLeg(leg);
  const match = `${leg.home} v ${leg.away}`;
  const note = result.status === "added"
    ? `Added ${slipLegLabel(leg)} · ${match}`
    : result.status === "replaced"
      ? `Swapped to ${slipLegLabel(leg)} · ${match}. One leg per match, so it replaced ${slipLegLabel(result.previous)}.`
      : result.status === "unchanged"
        ? `${slipLegLabel(leg)} is already on your slip`
        : result.status === "full"
          ? `Your slip is full at ${MAX_SLIP_LEGS} legs. Remove one to add another.`
          : "Your browser blocked saving the slip. Check that site data is allowed.";
  if (result.status === "replaced") {
    // A swap throws away the leg the user had chosen; offer it back.
    const previous = result.previous;
    toast({ message: note, action: { label: "Undo", run: () => { addSlipLeg(previous); } } });
  } else {
    window.dispatchEvent(new CustomEvent<string>(NOTE_EVENT, { detail: note }));
  }
  if (result.status === "added" || result.status === "replaced") {
    markOnboardingStep("accumulator");
  }
  return result;
}

export function onSlipNote(listener: (note: string) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<string>).detail);
  window.addEventListener(NOTE_EVENT, handler);
  return () => window.removeEventListener(NOTE_EVENT, handler);
}
