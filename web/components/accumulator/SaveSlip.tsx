"use client";

import { Check, ChevronDown, Loader2, Save, X } from "lucide-react";
import { Fragment, useState } from "react";
import { api, type SavedSlip, type SlipsResponse } from "@/lib/api";
import { describePick } from "@/lib/pickLabel";

/**
 * Saving a slip, and the record of saved slips.
 *
 * Accumulators were never persisted: the builder computed them in the browser
 * and nothing reached the database, so a subscriber could build for weeks with
 * no record of whether any landed. Saving is explicit rather than automatic —
 * the builder regenerates slips on every input change, and recording all of
 * them would fill the record with bets nobody took. A record of hypotheticals
 * is worth less than no record.
 */

export interface SlipLegInput {
  league: string;
  home: string;
  away: string;
  pick_label: string;
  match_date: string;
  fair_odds?: number | null;
  pick_prob?: number | null;
}

export function SaveSlipButton({ email, legs, combinedOdds, combinedProb, stake, tierLabel, onSaved }: {
  email: string | undefined;
  legs: SlipLegInput[];
  combinedOdds: number;
  combinedProb?: number | null;
  stake?: number | null;
  tierLabel?: string | null;
  /** Refresh the record after a save. Without it the slip was stored but the
   *  list on screen still showed the state from page load, so a user who had
   *  just saved saw nothing happen. */
  onSaved?: () => void;
}) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  // Signed out there is nobody to attribute the slip to, so say that rather
  // than offering a control that can only fail.
  if (!email) {
    return (
      <p className="text-caption text-ink-tertiary">
        <a href="/login" className="text-ds-accent underline underline-offset-2">Log in</a>{" "}
        to save this slip and have it graded when the matches finish.
      </p>
    );
  }

  async function save() {
    setState("saving"); setError(null);
    try {
      await api.saveSlip({
        email: email!,
        legs,
        combined_odds: combinedOdds,
        combined_prob: combinedProb ?? null,
        stake: stake ?? null,
        tier_label: tierLabel ?? null,
      });
      setState("saved");
      onSaved?.();
    } catch (e) {
      setState("idle");
      setError(e instanceof Error ? e.message : "Could not save slip.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={save}
        disabled={state !== "idle"}
        className="inline-flex min-h-11 items-center gap-2 rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-semibold text-ds-fg transition-colors duration-ds hover:bg-ds-hover disabled:opacity-60"
      >
        {state === "saving" ? <Loader2 size={15} strokeWidth={2} aria-hidden="true" className="animate-spin" />
          : state === "saved" ? <Check size={15} strokeWidth={2.5} aria-hidden="true" className="text-ds-win" />
          : <Save size={15} strokeWidth={2} aria-hidden="true" />}
        {state === "saved" ? "Saved" : state === "saving" ? "Saving…" : "Save this slip"}
      </button>
      {state === "saved" && (
        <span className="text-caption text-ink-tertiary">
          Added to{" "}
          <a href="#saved-slips" className="text-ds-accent underline underline-offset-2">
            your saved slips
          </a>{" "}
          — graded when every leg finishes.
        </span>
      )}
      {error && <span role="alert" className="text-caption text-ds-loss">{error}</span>}
    </div>
  );
}

function statusOf(s: SavedSlip): { label: string; cls: string } {
  if (s.won === null) return { label: "Open", cls: "text-ds-warn" };
  return s.won
    ? { label: "Won", cls: "text-ds-win" }
    : { label: "Lost", cls: "text-ds-loss" };
}

export function SavedSlipsRecord({ data }: { data: SlipsResponse | null }) {
  const [expanded, setExpanded] = useState<number | null>(null);
  if (!data || data.slips.length === 0) return null;
  const { totals } = data;

  return (
    <section id="saved-slips" className="scroll-mt-20 space-y-3">
      <div>
        <h2 className="text-xl font-semibold text-ink-primary">Your saved slips</h2>
        <p className="text-caption text-ink-tertiary mt-0.5">
          {/* Kept separate from the pick record on purpose: a slip is one bet
              over correlated legs, so its hit rate is not comparable with the
              per-pick rate and the two must never be read as one number. */}
          A slip is graded as a single bet — it lands only if every leg does.
          Counted separately from daily picks, whose hit rate is per pick.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Tile label="Saved" value={String(totals.total)} />
        <Tile label="Settled" value={String(totals.settled)} />
        <Tile label="Landed" value={String(totals.won)} tone="win" />
        <Tile
          label="Strike rate"
          value={data.hit_rate === null ? "—" : `${Math.round(data.hit_rate * 100)}%`}
          hint={totals.settled === 0 ? "none settled yet" : `of ${totals.settled} settled`}
        />
      </div>

      <div className="overflow-x-auto rounded-ds-md border border-ds-border" tabIndex={0} role="region" aria-label="Saved slips">
        <table className="w-full text-ds-sm">
          <thead className="bg-ds-hover text-ds-subtle">
            <tr>
              <th scope="col" className="p-2.5 text-left font-medium">Saved</th>
              <th scope="col" className="p-2.5 text-left font-medium">Slip</th>
              <th scope="col" className="p-2.5 text-right font-medium">Legs</th>
              <th scope="col" className="p-2.5 text-right font-medium">Odds</th>
              <th scope="col" className="p-2.5 text-right font-medium">Result</th>
            </tr>
          </thead>
          <tbody>
            {data.slips.map((s) => {
              const st = statusOf(s);
              const open = expanded === s.id;
              return (
                <Fragment key={s.id}>
                  <tr className="border-t border-ds-border">
                    <td className="p-2.5 tabular-nums text-ds-muted whitespace-nowrap">
                      {s.created_at.slice(0, 10)}
                    </td>
                    <td className="p-2.5 text-ds-fg">
                      {/* The whole row toggles: a lost slip has to be able to
                          say WHICH leg lost it, and with legs across three
                          countries that is the first thing anyone asks. */}
                      <button
                        type="button"
                        onClick={() => setExpanded(open ? null : s.id)}
                        aria-expanded={open}
                        aria-controls={`saved-slip-${s.id}`}
                        className="flex min-h-11 items-center gap-1.5 text-left hover:underline"
                      >
                        <ChevronDown
                          size={14}
                          strokeWidth={2}
                          aria-hidden="true"
                          className={`shrink-0 text-ds-subtle transition-transform duration-ds ${open ? "rotate-180" : ""}`}
                        />
                        <span>
                          {s.tier_label || "Custom"}
                          <span className="block text-ds-xs text-ds-subtle">
                            {s.legs.map((l) => `${l.home} v ${l.away}`).join(" · ")}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="p-2.5 text-right tabular-nums text-ds-fg">{s.leg_count}</td>
                    <td className="p-2.5 text-right tabular-nums text-ds-fg">{s.combined_odds.toFixed(2)}×</td>
                    <td className={`p-2.5 text-right font-semibold ${st.cls}`}>{st.label}</td>
                  </tr>
                  {open && (
                    <tr className="border-t border-ds-border/60 bg-ds-inset">
                      <td colSpan={5} className="p-0">
                        <ul id={`saved-slip-${s.id}`} className="divide-y divide-ds-border/60">
                          {s.legs.map((l, i) => {
                            const d = describePick(l.pick_label, l.home, l.away);
                            const graded = l.correct === 0 || l.correct === 1;
                            return (
                              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                                <span className="w-5 shrink-0">
                                  {!graded ? (
                                    <span className="text-ds-xs text-ds-subtle" title="Not graded yet">—</span>
                                  ) : l.correct === 1 ? (
                                    <Check size={15} strokeWidth={2.5} aria-hidden="true" className="text-ds-win" />
                                  ) : (
                                    <X size={15} strokeWidth={2.5} aria-hidden="true" className="text-ds-loss" />
                                  )}
                                  <span className="sr-only">
                                    {!graded ? "Not settled" : l.correct === 1 ? "Won" : "Lost"}
                                  </span>
                                </span>
                                <span className="min-w-0 flex-1 text-ds-sm text-ds-fg">
                                  {l.home} <span className="text-ds-subtle">v</span> {l.away}
                                </span>
                                <span className="text-ds-sm text-ds-fg">
                                  {d.selection}
                                  {d.market && <span className="ml-1.5 text-ds-xs text-ds-subtle">{d.market}</span>}
                                </span>
                                <span className="w-14 text-right text-ds-sm tabular-nums text-ds-muted">
                                  {graded && l.actual_h !== null && l.actual_h !== undefined
                                    ? `${l.actual_h}–${l.actual_a}`
                                    : "—"}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Tile({ label, value, hint, tone }: {
  label: string; value: string; hint?: string; tone?: "win";
}) {
  return (
    <div className="rounded-ds-md border border-ds-border bg-ds-raised p-3">
      <div className="text-ds-xs uppercase tracking-wide text-ds-subtle">{label}</div>
      <div className={`mt-1 text-ds-lg font-bold tabular-nums ${tone === "win" ? "text-ds-win" : "text-ds-fg"}`}>
        {value}
      </div>
      {hint && <div className="text-ds-xs text-ds-subtle mt-0.5">{hint}</div>}
    </div>
  );
}
