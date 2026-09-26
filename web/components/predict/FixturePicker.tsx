"use client";

import { CalendarDays, ChevronRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { Fixture, FixtureList, League } from "@/lib/api";
import { LeagueChips } from "./LeagueChips";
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
  horizonDays,
  scheduleless = false,
  home,
  away,
  onHome,
  onAway,
  pageSize = 10,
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
  horizonDays: number;
  /** No published schedule for this league: choose two teams instead. */
  scheduleless?: boolean;
  home?: string;
  away?: string;
  onHome?: (v: string) => void;
  onAway?: (v: string) => void;
  /** Number of fixtures revealed at a time. Keeps 90-day schedules scannable. */
  pageSize?: number;
}) {
  const listKey = `${league}:${team}:${list?.updated ?? ""}:${list?.count ?? 0}`;
  const [fixtureWindow, setFixtureWindow] = useState({ key: "", count: pageSize });
  const visibleCount = fixtureWindow.key === listKey ? fixtureWindow.count : pageSize;
  const visibleFixtures = list?.fixtures.slice(0, visibleCount) ?? [];
  const selectCls =
    "w-full min-h-[44px] rounded-ds-md border border-ds-border bg-ds-inset px-3 " +
    "text-ds-sm text-ds-fg focus:border-ds-accent transition-colors duration-ds";

  // The rail is the discoverable control; the select below stays as the
  // accessible one and the only practical way to reach the fortieth league.
  const rail = <LeagueChips leagues={leagues} value={league} onChange={onLeague} />;

  const competition = (
    <label className="block">
      {/* The rail above carries the same value, so this stops reading as a
          duplicate and starts reading as what it is: the way to reach any of
          the leagues the rail has scrolled past. */}
      <span className="block text-ds-xs font-medium uppercase tracking-wide text-ds-subtle mb-1.5">
        All competitions
      </span>
      <select className={selectCls} value={league} onChange={(e) => onLeague(e.target.value)}>
        {leagues.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
            {l.has_fixtures === false ? " — no schedule" : ""}
          </option>
        ))}
      </select>
    </label>
  );

  // No fixture list to offer, so the user names the pairing. Kept to leagues
  // that genuinely have no schedule: everywhere else, inventing a matchup is
  // exactly what the fixture-first flow was built to stop.
  if (scheduleless) {
    return (
      <Card as="section">
        <div className="grid gap-3 sm:grid-cols-2">
          {competition}
          <div className="flex items-end">
            <p className="text-ds-xs text-ds-subtle leading-relaxed">
              No published schedule for this league yet, so pick the two teams
              yourself. The model is trained on its full history.
            </p>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="block text-ds-xs font-medium uppercase tracking-wide text-ds-subtle mb-1.5">
              2 · Home team
            </span>
            <select
              className={selectCls}
              value={home ?? ""}
              onChange={(e) => onHome?.(e.target.value)}
              disabled={teams.length === 0}
            >
              {teams.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="block text-ds-xs font-medium uppercase tracking-wide text-ds-subtle mb-1.5">
              3 · Away team
            </span>
            <select
              className={selectCls}
              value={away ?? ""}
              onChange={(e) => onAway?.(e.target.value)}
              disabled={teams.length === 0}
            >
              {teams.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        </div>

        {!!home && home === away && (
          <p className="mt-3 text-ds-xs text-ds-warn">Pick two different teams.</p>
        )}
      </Card>
    );
  }

  return (
    <Card as="section">
      {rail}
      <div className="grid gap-3 sm:grid-cols-2">
        {competition}

        <label className="block">
          <span className="block text-ds-xs font-medium uppercase tracking-wide text-ds-subtle mb-1.5">
            Team <span className="normal-case font-normal">(optional)</span>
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
          Upcoming fixture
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
          // Two different situations that used to share one message. Telling a
          // user a league is "between seasons" when we simply have no schedule
          // source states a football fact we haven't checked, and hides a gap
          // that is ours to close.
          <p className="text-ds-sm text-ds-muted py-3">
            {list?.reason === "no_feed" ? (
              <>
                We don&apos;t have a schedule feed for this competition yet, so its
                fixtures can&apos;t be listed here. Predictions for it aren&apos;t
                available either.
              </>
            ) : (
              <>
                No scheduled fixtures in the next {horizonDays} days
                {team ? <> for <b>{team}</b></> : null}. This league may be between
                seasons, or its schedule may not be published yet.
              </>
            )}
          </p>
        ) : (
          <>
          <ul
            aria-label={`Upcoming fixtures${list.league_name ? ` for ${list.league_name}` : ""}`}
            className="divide-y divide-ds-border border border-ds-border rounded-ds-md overflow-hidden"
          >
            {visibleFixtures.map((f) => {
              const k = kickoff(f.date);
              const isSel = selected?.date === f.date && selected?.home === f.home;
              // Three states, not two. A fixture can be fully grounded,
              // priceable only from a lower division (offered, flagged), or
              // genuinely unpriceable (listed, locked).
              const provisional = (f.provisional_teams?.length ?? 0) > 0;
              const unpriceable = f.predictable === false && !provisional;
              return (
                <li key={`${f.date}-${f.home}`}>
                  <button
                    type="button"
                    data-fixture
                    onClick={() => onSelect(f)}
                    disabled={unpriceable}
                    aria-current={isSel ? "true" : undefined}
                    className={`w-full text-left px-3 py-2.5 min-h-[52px] flex items-center gap-3 transition-colors duration-ds ${
                      unpriceable
                        ? "bg-ds-raised cursor-not-allowed"
                        : isSel
                          ? "bg-ds-accent/10"
                          : "bg-ds-raised hover:bg-ds-hover"
                    }`}
                  >
                    <span className={`w-20 shrink-0 text-ds-xs tabular-nums leading-tight ${
                      unpriceable ? "text-ds-muted" : "text-ds-subtle"
                    }`}>
                      {k.day}
                      <br />
                      {k.time}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-ds-sm truncate ${
                        unpriceable ? "text-ds-muted" : "text-ds-fg"
                      }`}>
                        {f.home} <span className="text-ds-subtle">v</span> {f.away}
                      </span>
                      {unpriceable && (
                        <span className="block text-ds-xs text-ds-subtle mt-0.5">
                          {f.unpriced_teams?.length
                            ? `No ${list.league_name ?? "league"} history for ${f.unpriced_teams.join(" or ")}`
                            : "Not enough history in this competition to price"}
                        </span>
                      )}
                      {provisional && (
                        <span className="block text-ds-xs text-ds-subtle mt-0.5">
                          Provisional — {f.provisional_teams?.join(" and ")} rated from
                          {" "}last season&apos;s division
                        </span>
                      )}
                    </span>
                    {!unpriceable && (
                      <ChevronRight
                        size={15}
                        aria-hidden="true"
                        className={isSel ? "text-ds-accent" : "text-ds-subtle"}
                      />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {visibleFixtures.length < list.fixtures.length && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-ds-xs tabular-nums text-ds-subtle">
                Showing {visibleFixtures.length} of {list.fixtures.length} fixtures
              </span>
              <button
                type="button"
                onClick={() => setFixtureWindow({
                  key: listKey,
                  count: Math.min(visibleCount + pageSize, list.fixtures.length),
                })}
                className="motion-press inline-flex min-h-11 items-center rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-medium text-ds-fg hover:bg-ds-hover transition-colors duration-ds"
              >
                Show {Math.min(pageSize, list.fixtures.length - visibleFixtures.length)} more
              </button>
            </div>
          )}
          </>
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
          className="shrink-0 min-h-11 px-3 rounded-ds-md border border-ds-border-strong text-ds-xs font-medium text-ds-fg hover:bg-ds-hover transition-colors duration-ds"
        >
          Change
        </button>
      </div>
    </div>
  );
}
