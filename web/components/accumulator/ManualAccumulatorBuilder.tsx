"use client";

import { ChanceBadge } from "@/components/picks/ChanceBadge";
import { LeagueRecordLine } from "@/components/picks/LeagueRecordLine";
import { SlipChance } from "@/components/accumulator/SlipChance";
import { Check, Copy, MessageCircle, Search, Trash2 } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { Pick } from "@/lib/api";
import {
  accumulatorFixtureKey,
  accumulatorPickKey,
  formatManualAccumulatorForShare,
  summarizeManualAccumulator,
} from "@/lib/accumulator";
import { formatFixtureDate } from "@/lib/format";
import { displayPickTerms } from "@/lib/pickLabel";
import { SaveSlipButton } from "@/components/accumulator/SaveSlip";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { ScrollChips, type ScrollChipOption } from "@/components/ui/ScrollChips";
import { markOnboardingStep } from "@/lib/onboarding";

const PAGE_SIZE = 20;

interface FixtureGroup {
  key: string;
  picks: Pick[];
}

export function ManualAccumulatorBuilder({
  pool,
  targetLegs,
  email,
  onSaved,
}: {
  pool: Pick[];
  targetLegs: number;
  email?: string;
  onSaved?: () => void;
}) {
  const [selected, setSelected] = useState<Pick[]>([]);
  const [search, setSearch] = useState("");
  const [league, setLeague] = useState("all");
  const [minimumOdds, setMinimumOdds] = useState("");
  const [maximumOdds, setMaximumOdds] = useState("");
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search.trim().toLowerCase());

  const allowedKeys = useMemo(() => new Set(pool.map(accumulatorPickKey)), [pool]);
  useEffect(() => {
    setSelected((rows) => rows
      .filter((pick) => allowedKeys.has(accumulatorPickKey(pick)))
      .slice(0, targetLegs));
  }, [allowedKeys, targetLegs]);

  const leagueOptions = useMemo<ScrollChipOption[]>(() => {
    const rows = new Map<string, { label: string; count: number }>();
    for (const pick of pool) {
      const existing = rows.get(pick.league);
      rows.set(pick.league, {
        label: `${pick.flag || ""} ${pick.league_name || pick.league}`.trim(),
        count: (existing?.count || 0) + 1,
      });
    }
    return [
      { value: "all", label: "All leagues", note: `${pool.length} selections` },
      ...[...rows.entries()]
        .sort((a, b) => a[1].label.localeCompare(b[1].label))
        .map(([value, row]) => ({ value, label: row.label, note: String(row.count) })),
    ];
  }, [pool]);

  const minimum = Number.parseFloat(minimumOdds);
  const maximum = Number.parseFloat(maximumOdds);
  const hasInvalidRange = Number.isFinite(minimum) && Number.isFinite(maximum) && minimum > maximum;

  const groups = useMemo<FixtureGroup[]>(() => {
    if (hasInvalidRange) return [];
    const grouped = new Map<string, Pick[]>();
    for (const pick of pool) {
      if (league !== "all" && pick.league !== league) continue;
      if (Number.isFinite(minimum) && pick.fair_odds < minimum) continue;
      if (Number.isFinite(maximum) && pick.fair_odds > maximum) continue;
      const terms = displayPickTerms(pick);
      const haystack = [pick.home, pick.away, pick.league_name, terms.market, terms.selection]
        .join(" ")
        .toLowerCase();
      if (deferredSearch && !haystack.includes(deferredSearch)) continue;
      const key = accumulatorFixtureKey(pick);
      const rows = grouped.get(key) || [];
      rows.push(pick);
      grouped.set(key, rows);
    }
    return [...grouped.entries()]
      .map(([key, picks]) => ({
        key,
        picks: [...picks].sort((a, b) => b.pick_prob - a.pick_prob),
      }))
      .sort((a, b) => String(a.picks[0]?.date || "").localeCompare(String(b.picks[0]?.date || "")));
  }, [deferredSearch, hasInvalidRange, league, maximum, minimum, pool]);

  const totalPages = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const visibleGroups = groups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const selectedByFixture = useMemo(
    () => new Map(selected.map((pick) => [accumulatorFixtureKey(pick), pick])),
    [selected],
  );
  const summary = useMemo(() => summarizeManualAccumulator(selected), [selected]);
  const complete = selected.length === targetLegs && summary !== null;

  function resetPage() {
    setPage(1);
  }

  function choosePick(pick: Pick) {
    const fixtureKey = accumulatorFixtureKey(pick);
    const pickKey = accumulatorPickKey(pick);
    const current = selectedByFixture.get(fixtureKey);

    if (current && accumulatorPickKey(current) === pickKey) {
      setSelected((rows) => rows.filter((row) => accumulatorPickKey(row) !== pickKey));
      setMessage(null);
      return;
    }
    if (!current && selected.length >= targetLegs) {
      setMessage(`Your ${targetLegs}-leg slip is full. Remove a selection before adding another match.`);
      return;
    }
    setSelected((rows) => {
      const index = rows.findIndex((row) => accumulatorFixtureKey(row) === fixtureKey);
      if (index < 0) return [...rows, pick];
      const next = [...rows];
      next[index] = pick;
      return next;
    });
    markOnboardingStep("accumulator");
    setMessage(current ? "Selection replaced for this match." : null);
  }

  function removePick(pick: Pick) {
    const key = accumulatorPickKey(pick);
    setSelected((rows) => rows.filter((row) => accumulatorPickKey(row) !== key));
    setMessage(null);
  }

  async function copySelections() {
    if (!complete || !summary) return;
    try {
      await navigator.clipboard.writeText(formatManualAccumulatorForShare(summary));
      setCopied(true);
      setMessage(null);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage("Your browser blocked clipboard access. Use Share on WhatsApp instead.");
    }
  }

  const shareText = complete && summary ? formatManualAccumulatorForShare(summary) : "";

  return (
    <section className="space-y-5" aria-labelledby="manual-accumulator-title">
      <div className="card p-5 sm:p-6 space-y-5">
        <div>
          <div className="text-caption font-bold uppercase tracking-widest text-ds-accent">Build your own</div>
          <h2 id="manual-accumulator-title" className="font-display text-h2 font-bold text-ink-primary mt-1">
            Choose every match yourself
          </h2>
          <p className="text-body-sm text-ink-secondary mt-1 max-w-3xl">
            Pick one prediction from each match until your {targetLegs}-leg slip is complete. These are model fair odds for comparison—not bookmaker prices, and BankerAI does not take a stake.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_160px_160px]">
          <label className="space-y-1">
            <span className="text-caption font-semibold text-ink-secondary">Search matches or markets</span>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-tertiary" size={16} aria-hidden="true" />
              <Input
                type="search"
                value={search}
                onChange={(event) => { setSearch(event.target.value); resetPage(); }}
                placeholder="Team, league or market"
                className="pl-10"
              />
            </div>
          </label>
          <label className="space-y-1">
            <span className="text-caption font-semibold text-ink-secondary">Minimum fair odds</span>
            <Input
              type="number"
              inputMode="decimal"
              min="1.05"
              step="0.05"
              value={minimumOdds}
              onChange={(event) => { setMinimumOdds(event.target.value); resetPage(); }}
              placeholder="Any"
              invalid={hasInvalidRange}
            />
          </label>
          <label className="space-y-1">
            <span className="text-caption font-semibold text-ink-secondary">Maximum fair odds</span>
            <Input
              type="number"
              inputMode="decimal"
              min="1.05"
              step="0.05"
              value={maximumOdds}
              onChange={(event) => { setMaximumOdds(event.target.value); resetPage(); }}
              placeholder="Any"
              invalid={hasInvalidRange}
            />
          </label>
        </div>
        {hasInvalidRange && (
          <p role="alert" className="text-caption text-danger">Maximum fair odds must be greater than or equal to the minimum.</p>
        )}

        <ScrollChips
          value={league}
          options={leagueOptions}
          onChange={(value) => { setLeague(value); resetPage(); }}
          label="League"
          count={`${groups.length} matches · ${groups.reduce((count, group) => count + group.picks.length, 0)} predictions`}
          ariaLabel="Filter matches by league"
        />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {visibleGroups.map((group) => {
            const fixture = group.picks[0];
            const chosen = selectedByFixture.get(group.key);
            const slipFull = selected.length >= targetLegs && !chosen;
            const headingId = `manual-fixture-${group.key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
            return (
              <article key={group.key} className="card p-4 sm:p-5" aria-labelledby={headingId}>
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-outline-subtle pb-3">
                  <div>
                    <div className="text-caption text-ink-tertiary">
                      {fixture.flag} {fixture.league_name || fixture.league}
                      {fixture.date ? ` · ${formatFixtureDate(fixture.date)}` : ""}
                    </div>
                    <h3 id={headingId} className="text-body-lg font-bold text-ink-primary mt-1">
                      {fixture.home} v {fixture.away}
                    </h3>
                    <LeagueRecordLine league={fixture.league} name={fixture.league_name} className="mt-0.5" />
                  </div>
                  <span className="text-caption text-ink-tertiary">{group.picks.length} prediction{group.picks.length === 1 ? "" : "s"}</span>
                </div>

                <div className="grid gap-2 pt-3 sm:grid-cols-2">
                  {group.picks.map((pick) => {
                    const active = accumulatorPickKey(chosen || pick) === accumulatorPickKey(pick) && !!chosen;
                    const terms = displayPickTerms(pick);
                    return (
                      <Button
                        key={accumulatorPickKey(pick)}
                        type="button"
                        variant={active ? "primary" : "secondary"}
                        aria-pressed={active}
                        disabled={slipFull}
                        onClick={() => choosePick(pick)}
                        className="h-auto min-h-[76px] justify-between gap-3 p-3 text-left"
                      >
                        <span className="min-w-0">
                          <span className="block text-caption font-normal opacity-75">{terms.market || "Prediction"}</span>
                          <span className="block break-words font-semibold">{terms.selection}</span>
                        </span>
                        <span className="shrink-0 text-right tabular-nums">
                          <span className="block font-bold">{Math.round(pick.pick_prob * 100)}%</span>
                          <span className="block text-caption font-normal opacity-75">Fair {pick.fair_odds.toFixed(2)}</span>
                        </span>
                      </Button>
                    );
                  })}
                </div>
              </article>
            );
          })}

          {!hasInvalidRange && groups.length === 0 && (
            <div className="card p-6 text-center">
              <h3 className="font-semibold text-ink-primary">No matching predictions</h3>
              <p className="text-body-sm text-ink-secondary mt-1">Clear a filter or widen the fair-odds range.</p>
            </div>
          )}

          <Pagination
            page={page}
            totalPages={totalPages}
            onChange={setPage}
            totalItems={groups.length}
            pageSize={PAGE_SIZE}
            itemNoun="matches"
          />
        </div>

        <aside className="card p-4 sm:p-5 space-y-4 lg:sticky lg:top-24" aria-label="Your accumulator">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-caption font-bold uppercase tracking-widest text-ds-accent">Your accumulator</div>
              <h3 className="font-display text-h2 font-bold text-ink-primary mt-1">
                {selected.length} of {targetLegs} legs
              </h3>
            </div>
            {selected.length > 0 && (
              <Button type="button" size="sm" variant="ghost" icon={Trash2} onClick={() => { setSelected([]); setMessage(null); }}>
                Clear
              </Button>
            )}
          </div>

          <div
            className="h-2 overflow-hidden rounded-full bg-surface-hover"
            role="progressbar"
            aria-label="Accumulator selection progress"
            aria-valuemin={0}
            aria-valuemax={targetLegs}
            aria-valuenow={selected.length}
          >
            <div className="h-full bg-ds-accent transition-[width]" style={{ width: `${Math.min(100, (selected.length / targetLegs) * 100)}%` }} />
          </div>

          {selected.length === 0 ? (
            <p className="rounded-ds-md border border-dashed border-ds-border p-4 text-body-sm text-ink-secondary">
              Select a prediction from {targetLegs} different matches. Your selections will appear here.
            </p>
          ) : (
            <ol className="space-y-2">
              {selected.map((pick, index) => (
                <li key={accumulatorPickKey(pick)} className="rounded-ds-md border border-ds-border bg-ds-inset p-3">
                  <div className="flex items-start gap-2">
                    <span className="text-caption text-ink-tertiary tabular-nums">{index + 1}.</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-caption text-ink-tertiary break-words">{pick.home} v {pick.away}</div>
                      <div className="text-body-sm font-semibold text-ink-primary break-words">{displayPickTerms(pick).selection}</div>
                      <div className="text-caption text-ink-tertiary tabular-nums">Fair odds {pick.fair_odds.toFixed(2)}</div>
                      <LeagueRecordLine league={pick.league} name={pick.league_name} />
                    </div>
                    <ChanceBadge probability={pick.pick_prob} size="small" />
                    <Button type="button" size="sm" variant="ghost" aria-label={`Remove ${displayPickTerms(pick).selection} from ${pick.home} v ${pick.away}`} onClick={() => removePick(pick)}>
                      Remove
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}

          {summary && (
            <div className="space-y-2" aria-live="polite">
              <SlipChance
                legs={summary.legs}
                prob={summary.combined_prob}
                naive={summary.combined_prob_naive}
                penalty={summary.correlation_penalty}
              />
              <div className="rounded-ds-md border border-ds-border p-3">
                <div className="text-caption text-ink-tertiary">Combined model fair odds</div>
                <div className="text-body-lg font-bold text-ink-primary tabular-nums">{summary.combined_fair_odds.toFixed(2)}</div>
              </div>
            </div>
          )}

          {!complete && selected.length > 0 && (
            <p className="text-caption text-ink-secondary">Choose {targetLegs - selected.length} more match{targetLegs - selected.length === 1 ? "" : "es"} to complete this slip.</p>
          )}
          {complete && (
            <div className="flex items-center gap-2 rounded-ds-md border border-ds-accent/40 bg-ds-accent/10 p-3 text-body-sm font-semibold text-ds-accent" role="status">
              <Check size={16} strokeWidth={2.5} aria-hidden="true" /> Your {targetLegs}-leg slip is ready to review.
            </div>
          )}
          {message && <p role="alert" className="text-caption text-ds-warn">{message}</p>}

          <div className="space-y-2">
            <Button type="button" variant="primary" fullWidth icon={Copy} disabled={!complete} onClick={() => void copySelections()}>
              {copied ? "Copied" : "Copy selections"}
            </Button>
            {complete && (
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-medium text-ds-fg hover:bg-ds-hover"
              >
                <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share on WhatsApp
              </a>
            )}
          </div>

          {complete && summary && (
            <div className="border-t border-ds-border pt-4">
              <SaveSlipButton
                email={email}
                legs={selected.map((pick) => ({
                  league: pick.league,
                  home: pick.home,
                  away: pick.away,
                  pick_label: pick.pick_label,
                  match_date: String(pick.date ?? "").slice(0, 10),
                  fair_odds: pick.fair_odds,
                  pick_prob: pick.pick_prob,
                }))}
                combinedOdds={summary.combined_fair_odds}
                combinedProb={summary.combined_prob}
                stake={null}
                tierLabel="Build your own"
                onSaved={onSaved}
              />
            </div>
          )}

          <p className="text-caption text-ink-tertiary">
            Confirm the selections and actual prices on your betting platform. Estimated chances are not promises. 18+ · Play responsibly.
          </p>
        </aside>
      </div>
    </section>
  );
}
