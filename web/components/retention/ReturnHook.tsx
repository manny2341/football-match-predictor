"use client";

import { Bell, CalendarDays, ChevronRight, Settings2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { track } from "@vercel/analytics";
import { api, type Fixture } from "@/lib/api";
import { decisionHref } from "@/lib/decision";
import { usePreferences } from "@/lib/usePreferences";

interface ReadyFixture extends Fixture {
  league: string;
  leagueName: string;
}

function fixtureTime(value: string): number {
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`).getTime();
}

function kickoffLabel(value: string): string {
  const date = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}Z`);
  if (Number.isNaN(date.getTime())) return "Upcoming";
  return new Intl.DateTimeFormat("en-NG", {
    weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    timeZone: "Africa/Lagos",
  }).format(date);
}

export function ReturnHook({ identity }: { identity: string | null | undefined }) {
  const { preferences, ready, configured } = usePreferences(identity);
  const [fixture, setFixture] = useState<ReadyFixture | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const leagues = useMemo(() => preferences.favourite_leagues.slice(0, 4), [preferences.favourite_leagues]);
  const teams = useMemo(
    () => new Set(preferences.favourite_teams.map((team) => team.toLowerCase())),
    [preferences.favourite_teams],
  );

  useEffect(() => {
    if (!identity || !ready || !configured || leagues.length === 0) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    Promise.all(leagues.map((league) => api.fixtures({ league, days: 14 })))
      .then((responses) => {
        if (cancelled) return;
        const upcoming = responses.flatMap((response) => response.fixtures
          .filter((item) => item.predictable !== false && fixtureTime(item.date) > Date.now())
          .map((item) => ({
            ...item,
            league: response.league,
            leagueName: response.league_name || response.league,
          })));
        upcoming.sort((a, b) => fixtureTime(a.date) - fixtureTime(b.date));
        const teamMatch = teams.size
          ? upcoming.find((item) => teams.has(item.home.toLowerCase()) || teams.has(item.away.toLowerCase()))
          : undefined;
        setFixture(teamMatch || upcoming[0] || null);
      })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [configured, identity, leagues, ready, teams]);

  if (!identity || !ready) return null;

  if (!configured || leagues.length === 0) {
    return (
      <section className="border-t border-ds-border py-5" aria-labelledby="personalise-return">
        <div className="flex flex-col justify-between gap-4 rounded-ds-lg border border-ds-border bg-ds-raised p-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2 text-ds-xs font-medium uppercase tracking-wide text-ds-subtle"><Settings2 size={15} aria-hidden="true" /> Make your return screen useful</div>
            <h2 id="personalise-return" className="mt-2 font-display text-ds-lg font-bold text-ds-fg">Save the leagues and teams you follow</h2>
            <p className="mt-1 text-ds-sm text-ds-muted">BankerAI can bring the next relevant fixture straight to Match Predictor.</p>
          </div>
          <Link href="/settings" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-semibold text-ds-fg hover:border-ds-accent">Choose favourites <ChevronRight size={16} aria-hidden="true" /></Link>
        </div>
      </section>
    );
  }

  if (loading) {
    return <div className="border-t border-ds-border py-5" aria-label="Finding a fixture from your favourites" aria-busy="true"><div className="h-28 animate-pulse rounded-ds-lg bg-ds-inset" /></div>;
  }
  if (failed || !fixture) return null;

  const href = decisionHref("/predict", {
    league: fixture.league,
    leagueName: fixture.leagueName,
    date: fixture.date,
    home: fixture.home,
    away: fixture.away,
    source: "predictor",
  });
  const open = () => {
    track("personalised_return_hook_opened", { league: fixture.league });
    void api.event({
      email: identity,
      event_type: "cta_click",
      event_data: JSON.stringify({ action: "return_hook_opened", league: fixture.league }),
    });
  };

  return (
    <section className="border-t border-ds-border py-5" aria-labelledby="ready-match">
      <div className="flex flex-col justify-between gap-4 rounded-ds-lg border border-ds-accent/35 bg-ds-accent/10 p-5 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-ds-xs font-medium uppercase tracking-wide text-ds-accent"><CalendarDays size={15} aria-hidden="true" /> From your favourites</div>
          <h2 id="ready-match" className="mt-2 truncate font-display text-ds-lg font-bold text-ds-fg">{fixture.home} v {fixture.away}</h2>
          <p className="mt-1 text-ds-sm text-ds-muted">{fixture.leagueName} · {kickoffLabel(fixture.date)} WAT</p>
        </div>
        <Link href={href} onClick={open} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-110">Analyse this match <ChevronRight size={16} aria-hidden="true" /></Link>
      </div>
      <div className="mt-2 flex justify-end">
        <Link href="/notifications" className="inline-flex min-h-11 items-center gap-2 px-2 text-ds-xs text-ds-muted underline underline-offset-4 hover:text-ds-fg"><Bell size={14} aria-hidden="true" /> Email reminder choices</Link>
      </div>
    </section>
  );
}
