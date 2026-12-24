"use client";

import { CalendarDays, ChevronRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import type { Fixture, FixtureList, League } from "@/lib/api";
import { LeagueChips } from "./LeagueChips";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { Button } from "@/components/ui/Button";
import { parseKickoff } from "@/lib/kickoffTime";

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
/** Leagues shown as quick buttons; every other one is in the dropdown. */
const POPULAR_LEAGUES = 8;

export function kickoff(iso: string) {
  const parsed = parseKickoff({ value: iso });
  const d = new Date(parsed ? parsed.t : iso);
  const day = d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
  const time = parsed?.dateOnly ? "TBC" : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return { day, time, full: parsed?.dateOnly ? `${day}, time TBC` : `${day}, ${time}` };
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
  leaguesFailed = false,
  onRetryLeagues,
  onRetryFixtures,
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
  /** The competition list could not be loaded, even after a retry. */
  leaguesFailed?: boolean;
  onRetryLeagues?: () => void;
  onRetryFixtures?: () => void;
}) {
  const listKey = `${league}:${team}:${list?.updated ?? ""}:${list?.count ?? 0}`;
  const [fixtureWindow, setFixtureWindow] = useState({ key: "", count: pageSize });
  const visibleCount = fixtureWindow.key === listKey ? fixtureWindow.count : pageSize;
  const visibleFixtures = list?.fixtures.slice(0, visibleCount) ?? [];

  // One competition control, in two parts. The rail used to list all fifty
  // competitions beside a dropdown that listed them again, so the same choice
  // appeared twice and the dropdown read "Select..." until the rail loaded
  // and pushed it down. Now the rail holds the leagues people actually open
  // (those with a schedule, in the API's order, plus whichever is selected),
  // and the dropdown beside the heading is the way to every other one.
  const popular = leagues.filter((l) => l.has_fixtures !== false).slice(0, POPULAR_LEAGUES);
  const selectedLeague = leagues.find((l) => l.code === league);
  const railLeagues = selectedLeague && !popular.some((l) => l.code === league)
    ? [selectedLeague, ...popular]
    : popular;
  const rail = leagues.length === 0 && leaguesFailed
    ? <div className="mb-3 flex min-h-11 flex-wrap items-center gap-3 text-ds-sm text-ds-muted" role="alert">
        <span>We couldn&apos;t load the competitions.</span>
        {onRetryLeagues && (
          <Button variant="secondary" size="sm" onClick={onRetryLeagues}>Try again</Button>
        )}
      </div>
    : leagues.length === 0
    // Same height as the rail, so nothing moves when the leagues arrive.
    ? <div className="mb-3 flex gap-2" aria-hidden="true">
        {[0, 1, 2].map((i) => <div key={i} className="h-11 w-28 shrink-0 rounded-ds-md bg-ds-hover animate-pulse" />)}
      </div>
    : <LeagueChips leagues={railLeagues} value={league} onChange={onLeague} />;

  // The same control the track record uses, for the same reason: a native
  // <select> cannot show a flag, cannot mark an option as unavailable, and on
  // iOS is replaced by the system picker that ignores styling entirely. This
  // list runs to forty-odd competitions, so the flag is the fastest way to
  // find one and the "no schedule" hint is what stops a reader picking a
  // competition that has nothing to offer.
  //
  // Ordered the same way too: competitions with a schedule first, the rest
  // listed but marked, rather than hidden. A missing schedule is temporary.
  const competitionOptions = [
        ...leagues
          .filter((l) => l.has_fixtures !== false)
          .map((l) => ({ value: l.code, label: `${l.flag} ${l.name}` })),
        ...leagues
          .filter((l) => l.has_fixtures === false)
          .map((l) => ({
            value: l.code,
            label: `${l.flag} ${l.name}`,
            hint: "no schedule",
          })),
  ];
  const competition = (
    <Select
      label="Competition"
      value={league}
      onChange={onLeague}
      size="md"
      className="w-full"
      ariaLabel="Choose a competition"
      options={competitionOptions}
    />
  );

  // No fixture list to offer, so the user names the pairing. Kept to leagues
  // that genuinely have no schedule: everywhere else, inventing a matchup is
  // exactly what the fixture-first flow was built to stop.
  if (scheduleless) {
    return (
      <Card as="section" className="predict-glass-card">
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
          <Select
            label="2 · Home team"
            value={home ?? ""}
            onChange={(v) => onHome?.(v)}
            size="md"
            className="w-full"
            disabled={teams.length === 0}
            placeholder="Choose a team"
            options={teams.map((t) => ({ value: t, label: t }))}
          />
          <Select
            label="3 · Away team"
            value={away ?? ""}
            onChange={(v) => onAway?.(v)}
            size="md"
            className="w-full"
            disabled={teams.length === 0}
            placeholder="Choose a team"
            options={teams.map((t) => ({ value: t, label: t }))}
          />
        </div>

        {!!home && home === away && (
          <p className="mt-3 text-ds-xs text-ds-warn">Pick two different teams.</p>
        )}
      </Card>
    );
  }

  return (
    <Card as="section" className="predict-glass-card">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="text-[10px] font-bold uppercase tracking-widest text-ds-muted">Competition</span>
        <Select
          value={league}
          onChange={onLeague}
          size="md"
          className="w-auto max-w-[62%]"
          ariaLabel="Competition"
          placeholder="All competitions"
          options={competitionOptions}
        />
      </div>
      {rail}

      <Select
        label="Team (optional)"
        value={team}
        onChange={onTeam}
        size="md"
        className="w-full"
        disabled={teams.length === 0}
        options={[
          { value: "", label: "All teams in this league" },
          ...teams.map((t) => ({ value: t, label: t })),
        ]}
      />

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
          Upcoming matches
        </span>
        {list?.updated && (
          <span className="inline-flex items-center gap-1 text-ds-xs text-ds-subtle">
            <RefreshCw size={11} strokeWidth={2} aria-hidden="true" />
            Synced {relativeAge(list.updated)}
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
        ) : list?.unavailable ? (
          <div className="flex min-h-11 flex-wrap items-center gap-3 py-3 text-ds-sm text-ds-muted" role="alert">
            <span>We couldn&apos;t load the matches. Wait a minute, then try again.</span>
            {onRetryFixtures && (
              <Button variant="secondary" size="sm" onClick={onRetryFixtures}>Try again</Button>
            )}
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
            {visibleFixtures.map((f, index) => {
              const k = kickoff(f.date);
              // One heading per day instead of the date repeated on every row.
              const newDay = index === 0 || kickoff(visibleFixtures[index - 1].date).day !== k.day;
              const isSel = selected?.date === f.date && selected?.home === f.home;
              // Three states, not two. A fixture can be fully grounded,
              // priceable only from a lower division (offered, flagged), or
              // genuinely unpriceable (listed, locked).
              const provisional = (f.provisional_teams?.length ?? 0) > 0;
              const unpriceable = f.predictable === false && !provisional;
              return (
                <li key={`${f.date}-${f.home}`}>
                  {newDay && (
                    <div className="bg-ds-inset px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-ds-subtle">
                      {k.day}
                    </div>
                  )}
                  <button
                    type="button"
                    data-fixture
                    onClick={() => onSelect(f)}
                    disabled={unpriceable}
                    aria-current={isSel ? "true" : undefined}
                    className={`w-full text-left px-3 py-3 min-h-[52px] flex items-center gap-3 transition-colors duration-ds ${
                      unpriceable
                        ? "bg-ds-raised cursor-not-allowed"
                        : isSel
                          ? "bg-ds-accent/10"
                          : "bg-ds-raised hover:bg-ds-hover"
                    }`}
                  >
                    <span className={`w-12 shrink-0 text-ds-sm font-medium tabular-nums ${
                      unpriceable ? "text-ds-muted" : "text-ds-subtle"
                    }`}>
                      {k.time}
                    </span>
                    <span className="min-w-0 flex-1">
                      {/* Wraps instead of truncating: at 390px the home page
                          picker cut "Everton v Cove…" and "Leeds v Tottenh…". */}
                      <span className={`block text-ds-sm leading-snug [overflow-wrap:anywhere] ${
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
          {/* Shown whenever the list is longer than one page — not only while
              more remain. Previously the whole row unmounted once everything
              was visible, so expanding was one-way: the "Show more" button was
              replaced by nothing, the count disappeared with it, and the only
              route back to ten fixtures was changing competition or reloading
              the page. Expanding a list has to be reversible by the control
              that expanded it. */}
          {list.fixtures.length > pageSize && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-ds-xs tabular-nums text-ds-subtle">
                Showing {visibleFixtures.length} of {list.fixtures.length} fixtures
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {visibleCount > pageSize && (
                  <button
                    type="button"
                    onClick={() => setFixtureWindow({ key: listKey, count: pageSize })}
                    className="motion-press inline-flex min-h-11 items-center rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-medium text-ds-fg hover:bg-ds-hover transition-colors duration-ds"
                  >
                    Show less
                  </button>
                )}
                {visibleFixtures.length < list.fixtures.length && (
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
                )}
              </div>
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
    // Pinned just under the 69px site header. It used to target top-0, behind
    // the header, and sat inside a panel with overflow:hidden, which stops
    // sticky positioning altogether, so it scrolled away with the page.
    <div className="sticky top-[calc(69px+env(safe-area-inset-top,0px))] z-20 -mx-4 px-4 py-3 bg-ds-bg border-b border-ds-border">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {/* Wraps rather than truncating: at 375px this read "Premier Lea…". */}
          <div className="flex flex-wrap items-center gap-x-2 text-ds-xs text-ds-subtle">
            {flag && <span aria-hidden="true">{flag}</span>}
            <span>{leagueName}</span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums">
              <CalendarDays size={11} strokeWidth={2} aria-hidden="true" />
              {k.full}
            </span>
          </div>
          <div className="text-ds-base font-semibold leading-snug text-ds-fg [overflow-wrap:anywhere]">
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
