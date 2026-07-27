"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type League } from "@/lib/api";
import { seasonStatus, seasonResumeLabel } from "@/lib/season";
import {
  loadPreferences, savePreferences,
  RISK_BANDS, MARKET_LABELS,
  type UserPreferences, type RiskTolerance, type Market,
} from "@/lib/preferences";
import {
  getMyReferralCode, buildReferralLink, buildWhatsAppShare,
} from "@/lib/referrals";

export default function SettingsPage() {
  const [prefs, setPrefs] = useState<UserPreferences>(loadPreferences());
  const [leagues, setLeagues] = useState<League[]>([]);
  const [teamsByLeague, setTeamsByLeague] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState(false);
  const [teamQuery, setTeamQuery] = useState("");

  useEffect(() => { api.leagues().then(setLeagues).catch(() => {}); }, []);

  useEffect(() => {
    // Only load teams for the user's favourite leagues (or all if none picked).
    const codes = prefs.favourite_leagues.length > 0
      ? prefs.favourite_leagues
      : leagues.map((l) => l.code);
    (async () => {
      const map: Record<string, string[]> = {};
      for (const c of codes) {
        if (teamsByLeague[c]) { map[c] = teamsByLeague[c]; continue; }
        try { map[c] = await api.teams(c); } catch { map[c] = []; }
      }
      setTeamsByLeague(map);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagues, prefs.favourite_leagues.join(",")]);

  function update<K extends keyof UserPreferences>(k: K, v: UserPreferences[K]) {
    setPrefs((p) => ({ ...p, [k]: v }));
    setSaved(false);
  }

  function toggle<T extends string>(list: T[], val: T): T[] {
    return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
  }

  function submit() {
    savePreferences(prefs);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  }

  const allTeams = Object.entries(teamsByLeague)
    .flatMap(([lg, ts]) => ts.map((t) => ({ league: lg, name: t })))
    .filter((t) =>
      !teamQuery || t.name.toLowerCase().includes(teamQuery.toLowerCase())
    )
    .sort((a, b) => a.name.localeCompare(b.name));

  const myCode = typeof window !== "undefined" ? getMyReferralCode() : null;
  const [copiedLink, setCopiedLink] = useState(false);

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold">⚙️ Your preferences</h1>
        <p className="text-neutral-400 mt-1">
          These settings personalize your Top Picks feed — you'll see different
          matches from other users based on what you tell us.
        </p>
      </div>

      {myCode && (
        <section className="card p-6 border-ng-green/40">
          <h2 className="text-xl font-semibold mb-1">🎁 Your referral link</h2>
          <p className="text-ink-secondary text-body-sm mb-3">
            Every 3 friends who join with your invite code = 1 free week of Silver.
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <code className="flex-1 min-w-0 bg-surface-base border border-outline-subtle rounded-md px-3 py-2 text-caption text-ink-primary break-all">
              {buildReferralLink(myCode)}
            </code>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(buildReferralLink(myCode)).then(() => {
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }).catch(() => {});
              }}
              className="bg-surface-base border border-outline-subtle hover:border-outline-strong text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-md transition-colors"
            >
              {copiedLink ? "✓ Copied" : "📋 Copy"}
            </button>
          </div>
          <a
            href={buildWhatsAppShare(myCode)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex bg-gradient-brand text-white font-semibold px-4 py-2.5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all text-body-sm"
          >
            💬 Share on WhatsApp
          </a>
          <div className="text-caption text-ink-tertiary mt-3">
            Your code: <span className="font-mono text-ink-primary">{myCode}</span>
          </div>
        </section>
      )}

      {/* Risk tolerance */}
      <section className="card p-6">
        <h2 className="text-xl font-semibold mb-1">Risk tolerance</h2>
        <p className="text-neutral-500 text-sm mb-4">
          Controls how much variance we surface in your picks.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {(Object.keys(RISK_BANDS) as RiskTolerance[]).map((r) => {
            const info = RISK_BANDS[r];
            const active = prefs.risk_tolerance === r;
            return (
              <button
                key={r}
                onClick={() => update("risk_tolerance", r)}
                className={`text-left border rounded-lg p-4 transition ${
                  active
                    ? "border-ng-green bg-ng-green/10"
                    : "border-bg-border hover:border-neutral-500"
                }`}
              >
                <div className={`font-bold ${active ? "text-ng-green-light" : ""}`}>
                  {info.label}
                </div>
                <div className="text-xs text-neutral-500 mt-1">
                  {Math.round(info.min * 100)}%-{Math.round(info.max * 100)}% confidence
                </div>
                <div className="text-sm mt-2">{info.desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Favourite leagues */}
      <section className="card p-6">
        <h2 className="text-xl font-semibold mb-1">Favourite leagues</h2>
        <p className="text-neutral-500 text-sm mb-4">
          Pick any — leave empty to see picks from all 24 leagues. Off-season leagues are dimmed;
          they'll show real fixtures again when their season starts.
        </p>
        <div className="flex flex-wrap gap-2">
          {leagues.map((l) => {
            const on = prefs.favourite_leagues.includes(l.code);
            const status = seasonStatus(l.code);
            const off = status === "off_season";
            const resume = seasonResumeLabel(l.code);
            return (
              <button
                key={l.code}
                onClick={() => update("favourite_leagues",
                                     toggle(prefs.favourite_leagues, l.code))}
                title={off ? `Off-season — returns ${resume || "soon"}` : undefined}
                className={`px-3 py-2 rounded-full border text-sm transition-colors ${
                  on
                    ? off
                      ? "bg-ng-green/60 border-ng-green/60 text-white/85"
                      : "bg-ng-green border-ng-green text-white"
                    : off
                      ? "border-bg-border/50 text-neutral-500 opacity-60 hover:opacity-80"
                      : "border-bg-border text-neutral-400 hover:border-neutral-500"
                }`}
              >
                {l.flag} {l.name}
                {off && (
                  <span className="ml-1.5 text-[10px] uppercase tracking-wider opacity-80">
                    · off · returns {resume}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Favourite teams */}
      <section className="card p-6">
        <h2 className="text-xl font-semibold mb-1">Favourite teams</h2>
        <p className="text-neutral-500 text-sm mb-2">
          We'll boost picks that feature your teams. Type to search.
        </p>
        <input
          value={teamQuery}
          onChange={(e) => setTeamQuery(e.target.value)}
          placeholder="Search Man City, Barcelona, Arsenal, …"
          className="w-full bg-bg-dark border border-bg-border rounded-md px-3 py-2 text-sm mb-3"
        />
        <div className="flex flex-wrap gap-2">
          {prefs.favourite_teams.map((t) => (
            <button
              key={t}
              onClick={() => update("favourite_teams",
                                   prefs.favourite_teams.filter((x) => x !== t))}
              className="px-3 py-1 rounded-full bg-ng-green text-white text-sm"
            >
              {t} ×
            </button>
          ))}
        </div>
        {teamQuery && (
          <div className="mt-3 max-h-64 overflow-y-auto flex flex-wrap gap-2">
            {allTeams
              .filter((t) => !prefs.favourite_teams.includes(t.name))
              .slice(0, 40)
              .map((t) => (
                <button
                  key={`${t.league}-${t.name}`}
                  onClick={() => {
                    update("favourite_teams", [...prefs.favourite_teams, t.name]);
                    setTeamQuery("");
                  }}
                  className="px-3 py-1 rounded-full border border-bg-border text-sm hover:border-ng-green-light"
                >
                  + {t.name}
                </button>
              ))}
            {allTeams.length === 0 && (
              <span className="text-neutral-500 text-sm">No teams found — pick a favourite league first.</span>
            )}
          </div>
        )}
      </section>

      {/* Preferred markets */}
      <section className="card p-6">
        <h2 className="text-xl font-semibold mb-1">Preferred markets</h2>
        <p className="text-neutral-500 text-sm mb-4">
          Which bet types you're most interested in.
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(MARKET_LABELS) as Market[]).map((m) => {
            const on = prefs.preferred_markets.includes(m);
            return (
              <button
                key={m}
                onClick={() => update("preferred_markets",
                                     toggle(prefs.preferred_markets, m))}
                className={`px-3 py-2 rounded-full border text-sm ${
                  on ? "bg-ng-green border-ng-green text-white"
                     : "border-bg-border text-neutral-400 hover:border-neutral-500"
                }`}
              >
                {MARKET_LABELS[m]}
              </button>
            );
          })}
        </div>
      </section>

      <div className="flex items-center gap-4">
        <button
          onClick={submit}
          className="bg-ng-green hover:bg-ng-green-light px-6 py-3 rounded-md font-semibold"
        >
          Save preferences
        </button>
        <Link href="/picks" className="text-neutral-400 hover:text-white text-sm">
          See personalized picks →
        </Link>
        {saved && <span className="text-ng-green-light text-sm">✓ Saved</span>}
      </div>
    </div>
  );
}
