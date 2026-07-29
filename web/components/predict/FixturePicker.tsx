"use client";

import { CalendarDays, ChevronRight, RefreshCw } from "lucide-react";
import type { Fixture, FixtureList, League } from "@/lib/api";
import { Card } from "@/components/ui/Card";

/**
 * League → Team → Upcoming fixture.
 *
 * Replaces two free-text team dropdowns, which let a user "predict"
 * Arsenal vs Barcelona — a fixture that does not exist and never will. Every
 * option here is a real scheduled match from the ingest feed.
 *
 * The freshness stamp is the fixtures file's actual modification time, passed
 * through from the API. It is not the request time: a label that always reads
 * "just now" asserts the data is current when it may be days old, which is the
 * failure this is meant to prevent.
 */
export function kickoff(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return { day, time, full: `${day}, ${time}` };
}

export function relativeAge(iso: string | null): string {
  if (!iso) return "unknown";
  const mins = Math.max(0, (Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 90) return `${Math.round(mins)} min ago`;
  const hrs = mins / 60;
  if (hrs < 36) return `${Math.round(hrs)}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function FixturePicker({
  leagues,
  league,
  onLeague,
  teams,
  team,
  onTeam,
  list,
  loading,
  onSelect,
  selected,
}: {
  leagues: League[];
  league: string;
  onLeague: (v: string) => void;
  teams: string[];
  team: string;
  onTeam: (v: string) => void;
  list: FixtureList | null;
  loading: boolean;
  onSelect: (f: Fixture) => void;
  selected: Fixture | null;
}) {
  const selectCls =
    "w-full min-h-[44px] rounded-ds-md border border-ds-border bg-ds-inset px-3 " +
    "text-ds-sm text-ds-fg focus:border-ds-accent transition-colors duration-ds";

  return (
    <Card as="section">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="block text-ds-xs font-medium uppercase tracking-wide text-ds-subtle mb-1.5">
            1 · Competition
          </span>
          <select className={selectCls} value={league} onChange={(e) => onLeague(e.target.value)}>
            {leagues.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="block text-ds-xs font-medium uppercase tracking-wide text-ds-subtle mb-1.5">
            2 · Team <span className="normal-case font-normal">(optional)</span>
          </span>
          <select
            className={selectCls}
            value={team}
            onChange={(e) => onTeam(e.target.value)}
            disabled={teams.length === 0}
          >
            <option value="">All teams in this league</option>
            {teams.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-2">
        <span className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
          3 · Upcoming fixture
        </span>
        {list?.updated && (
          <span className="inline-flex items-center gap-1.5 text-ds-xs text-ds-subtle">
            <RefreshCw size={11} strokeWidth={2} aria-hidden="true" />
            Schedule synced {relativeAge(list.updated)}
          </span>
        )}
      </div>

      <div className="mt-2">
        {loading ? (
          <div className="space-y-2" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 rounded-ds-md bg-ds-hover animate-pulse" />
            ))}
          </div>
        ) : !list || list.count === 0 ? (
          <p className="text-ds-sm text-ds-muted py-3">
            No scheduled fixtures in the next 30 days
            {team ? <> for <b>{team}</b></> : null}. This league may be between seasons,
            or its schedule may not be published yet.
          </p>
        ) : (
          <ul className="divide-y divide-ds-border border border-ds-border rounded-ds-md overflow-hidden">
            {list.fixtures.map((f) => {
              const k = kickoff(f.date);
              const isSel = selected?.date === f.date && selected?.home === f.home;
              return (
                <li key={`${f.date}-${f.home}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(f)}
                    aria-current={isSel ? "true" : undefined}
                    className={`w-full text-left px-3 py-2.5 min-h-[52px] flex items-center gap-3 transition-colors duration-ds ${
                      isSel ? "bg-ds-accent/10" : "bg-ds-raised hover:bg-ds-hover"
                    }`}
                  >
                    <span className="w-20 shrink-0 text-ds-xs text-ds-subtle tabular-nums leading-tight">
                      {k.day}
                      <br />
                      {k.time}
                    </span>
                    <span className="min-w-0 flex-1 text-ds-sm text-ds-fg truncate">
                      {f.home} <span className="text-ds-subtle">v</span> {f.away}
                    </span>
                    <ChevronRight
                      size={15}
                      aria-hidden="true"
                      className={isSel ? "text-ds-accent" : "text-ds-subtle"}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

/**
 * The selected fixture, pinned. Sticky so it stays on screen while the
 * prediction below is read or re-run — the brief's requirement that the user
 * can never lose track of which match they are looking at.
 */
export function SelectedFixtureBar({
  fixture,
  leagueName,
  flag,
  onChange,
}: {
  fixture: Fixture;
  leagueName: string;
  flag?: string;
  onChange: () => void;
}) {
  const k = kickoff(fixture.date);
  return (
    <div className="sticky top-0 z-20 -mx-4 px-4 py-2.5 bg-ds-bg/95 backdrop-blur-sm border-b border-ds-border">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-ds-xs text-ds-subtle">
            {flag && <span aria-hidden="true">{flag}</span>}
            <span className="truncate">{leagueName}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <CalendarDays size={11} strokeWidth={2} aria-hidden="true" />
              {k.full}
            </span>
          </div>
          <div className="text-ds-base font-semibold text-ds-fg truncate">
            {fixture.home} <span className="text-ds-subtle font-normal">v</span> {fixture.away}
          </div>
        </div>
        <button
          type="button"
          onClick={onChange}
          className="shrink-0 min-h-[36px] px-3 rounded-ds-md border border-ds-border-strong text-ds-xs font-medium text-ds-fg hover:bg-ds-hover transition-colors duration-ds"
        >
          Change
        </button>
      </div>
    </div>
  );
}
