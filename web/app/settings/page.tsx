"use client";

import { Flame, Gift, MessageCircle, Scale, Settings, Shield, X, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/useSession";
import Link from "next/link";
import { api, type League } from "@/lib/api";
import {
  loadPreferences, savePreferences,
  RISK_BANDS, MARKET_LABELS,
  type UserPreferences, type RiskTolerance, type Market,
} from "@/lib/preferences";
import {
  getMyReferralCode, buildReferralLink, buildWhatsAppShare,
} from "@/lib/referrals";
import { SectionHeader } from "@/components/more/primitives";
import { SUPPORTED_LEAGUES } from "@/lib/trackRecord";

export default function SettingsPage() {
  const [prefs, setPrefs] = useState<UserPreferences>(loadPreferences());
  const [leagues, setLeagues] = useState<League[]>([]);
  const [teamsByLeague, setTeamsByLeague] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState(false);
  const { user } = useSession();
  const router = useRouter();
  // Typed confirmation rather than a checkbox: this is irreversible, and Play
  // reviews the flow. An accidental tap must not be able to reach it.
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [teamQuery, setTeamQuery] = useState("");

  useEffect(() => { api.leagues().then(setLeagues).catch(() => {}); }, []);

  useEffect(() => {
    const codes = prefs.favourite_leagues.length > 0
      ? prefs.favourite_leagues
      : leagues.map((l) => l.code);
    (async () => {
      const map: Record<string, string[]> = {};
      for (const code of codes) {
        try {
          const teams = await api.teams(code);
          map[code] = teams;
        } catch { /* ignore */ }
      }
      setTeamsByLeague(map);
    })();
  }, [leagues, prefs.favourite_leagues.join(",")]);

  function update<K extends keyof UserPreferences>(k: K, v: UserPreferences[K]) {
    setPrefs((p) => ({ ...p, [k]: v }));
    setSaved(false);
    setDirty(true);
  }

  function toggle<T extends string>(list: T[], val: T): T[] {
    return list.includes(val) ? list.filter((x) => x !== val) : [...list, val];
  }

  function submit() {
    savePreferences(prefs);
    setSaved(true);
    setDirty(false);
    setTimeout(() => setSaved(false), 3000);
  }

  const allTeams = Object.entries(teamsByLeague)
    .flatMap(([lg, ts]) => ts.map((t) => ({ league: lg, name: t })))
    .filter((t) => !teamQuery || t.name.toLowerCase().includes(teamQuery.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  const myCode = typeof window !== "undefined" ? getMyReferralCode() : null;
  const [copiedLink, setCopiedLink] = useState(false);

  const activeBand = RISK_BANDS[prefs.risk_tolerance];

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 sm:py-10 space-y-8 pb-32">
      {/* Hero */}
      <header className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className="font-display text-h1 font-extrabold text-ink-primary">
            <Settings size={16} strokeWidth={2} aria-hidden="true" /> Preferences
          </h1>
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-info/10 border border-info/40 text-info text-caption font-semibold">
            {activeBand.label} risk
          </span>
        </div>
        <p className="text-body-sm text-ink-secondary max-w-2xl leading-relaxed">
          These settings personalise your Top Picks feed. Two users with different preferences
          see genuinely different picks — this is where you tune the AI to your style.
        </p>
      </header>

      {/* Live summary */}
      <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4 grid grid-cols-3 gap-3">
        <SummaryTile
          label="Risk profile"
          value={activeBand.label}
          hint={`${Math.round(activeBand.min * 100)}–${Math.round(activeBand.max * 100)}%`}
        />
        <SummaryTile
          label="Favourite leagues"
          value={prefs.favourite_leagues.length ? String(prefs.favourite_leagues.length) : "All"}
          hint={prefs.favourite_leagues.length ? "selected" : "no filter"}
        />
        <SummaryTile
          label="Favourite teams"
          value={prefs.favourite_teams.length ? String(prefs.favourite_teams.length) : "0"}
          hint="boosted"
        />
      </div>

      {/* Risk tolerance */}
      <section className="space-y-3">
        <SectionHeader title="Risk tolerance" hint="Controls variance in your feed" />
        <div className="grid gap-3 sm:grid-cols-3">
          {(Object.keys(RISK_BANDS) as RiskTolerance[]).map((r) => {
            const info = RISK_BANDS[r];
            const active = prefs.risk_tolerance === r;
            const Icon: LucideIcon = r === "safe" ? Shield : r === "balanced" ? Scale : Flame;
            return (
              <button
                key={r}
                onClick={() => update("risk_tolerance", r)}
                className={`motion-press text-left border rounded-2xl p-4 transition-all duration-200 ${
                  active
                    ? "border-ng-green bg-ng-green/10 shadow-glow-brand"
                    : "border-outline-subtle bg-surface-base/60 backdrop-blur-sm hover:border-ng-green/40 hover:bg-surface-hover"
                }`}
              >
                <div className="mb-1.5"><Icon size={22} strokeWidth={2} aria-hidden="true" /></div>
                <div className={`font-display font-bold text-body ${active ? "text-ds-accent" : "text-ink-primary"}`}>
                  {info.label}
                </div>
                <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mt-1">
                  {Math.round(info.min * 100)}-{Math.round(info.max * 100)}%
                </div>
                <div className="text-body-sm text-ink-secondary mt-2 leading-relaxed">
                  {info.desc}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Favourite leagues */}
      <section className="space-y-3">
        <SectionHeader
          title="Favourite leagues"
          hint={prefs.favourite_leagues.length ? `${prefs.favourite_leagues.length} selected` : "All leagues"}
        />
        <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4">
          <p className="text-caption text-ink-tertiary mb-3">
            Leave empty to see picks from all {SUPPORTED_LEAGUES} leagues.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {leagues.map((l) => {
              const on = prefs.favourite_leagues.includes(l.code);
              return (
                <button
                  key={l.code}
                  onClick={() => update("favourite_leagues",
                                       toggle(prefs.favourite_leagues, l.code))}
                  className={`motion-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-body-sm font-semibold transition-all duration-200 min-h-[36px] ${
                    on
                      ? "bg-ds-accent text-ds-accent-fg border-ng-green shadow-glow-brand"
                      : "bg-surface-base/60 border-outline-subtle text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
                  }`}
                >
                  <span aria-hidden="true">{l.flag}</span>
                  <span>{l.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Favourite teams */}
      <section className="space-y-3">
        <SectionHeader
          title="Favourite teams"
          hint={prefs.favourite_teams.length ? `${prefs.favourite_teams.length} boosted` : "Optional"}
        />
        <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4 space-y-3">
          <p className="text-caption text-ink-tertiary">
            We'll boost picks that feature your teams. Type to search across your favourite leagues.
          </p>
          <div className="relative">
            <input
              value={teamQuery}
              onChange={(e) => setTeamQuery(e.target.value)}
              placeholder="Search Man City, Barcelona, Arsenal…"
              className="w-full bg-surface-base border border-outline-subtle rounded-xl px-4 py-2.5 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green focus:outline-none transition-colors"
            />
            {teamQuery && (
              <button
                onClick={() => setTeamQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-tertiary hover:text-ink-primary"
                aria-label="Clear search"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            )}
          </div>
          {prefs.favourite_teams.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {prefs.favourite_teams.map((t) => (
                <button
                  key={t}
                  onClick={() => update("favourite_teams",
                                       prefs.favourite_teams.filter((x) => x !== t))}
                  className="motion-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-ds-accent text-ds-accent-fg text-body-sm font-semibold hover:brightness-110 transition-all min-h-[36px]"
                >
                  <span>{t}</span>
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}
          {teamQuery && (
            <div className="max-h-64 overflow-y-auto flex flex-wrap gap-1.5 pt-2 border-t border-outline-subtle/60">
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
                    className="motion-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-outline-subtle bg-surface-base text-body-sm text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary transition-all min-h-[36px]"
                  >
                    <span aria-hidden="true">+</span>
                    <span>{t.name}</span>
                  </button>
                ))}
              {allTeams.length === 0 && (
                <span className="text-caption text-ink-tertiary py-2">
                  No teams found — pick a favourite league first to load its roster.
                </span>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Preferred markets */}
      <section className="space-y-3">
        <SectionHeader
          title="Preferred markets"
          hint={prefs.preferred_markets.length ? `${prefs.preferred_markets.length} selected` : "All markets"}
        />
        <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4">
          <p className="text-caption text-ink-tertiary mb-3">
            Empty = surface every market. Pick specific ones to focus the feed.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(MARKET_LABELS) as Market[]).map((m) => {
              const on = prefs.preferred_markets.includes(m);
              return (
                <button
                  key={m}
                  onClick={() => update("preferred_markets",
                                       toggle(prefs.preferred_markets, m))}
                  className={`motion-press px-3 py-1.5 rounded-full border text-body-sm font-semibold transition-all duration-200 min-h-[36px] ${
                    on
                      ? "bg-ds-accent text-ds-accent-fg border-ng-green shadow-glow-brand"
                      : "bg-surface-base/60 border-outline-subtle text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
                  }`}
                >
                  {MARKET_LABELS[m]}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Referral link */}
      {myCode && (
        <section className="rounded-2xl border border-ng-green/30 bg-gradient-to-br from-ng-green/10 via-surface-raised to-surface-hover p-5">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg" aria-hidden="true"><Gift size={16} strokeWidth={2} aria-hidden="true" /></span>
            <h2 className="font-display font-bold text-ink-primary">Your referral link</h2>
          </div>
          <p className="text-body-sm text-ink-secondary mb-3">
            Every 3 friends who join with your code = 1 free week of Silver.
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <code className="flex-1 min-w-0 bg-surface-base border border-outline-subtle rounded-lg px-3 py-2 text-caption text-ink-primary break-all font-mono">
              {buildReferralLink(myCode)}
            </code>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(buildReferralLink(myCode)).then(() => {
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }).catch(() => {});
              }}
              className="motion-press bg-surface-hover border border-outline-subtle hover:border-outline-strong text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-lg transition-colors"
            >
              {copiedLink ? "Copied" : "Copy"}
            </button>
          </div>
          <a
            href={buildWhatsAppShare(myCode)}
            target="_blank"
            rel="noopener noreferrer"
            className="motion-press inline-flex items-center gap-2 bg-gradient-brand text-white font-semibold px-4 py-2.5 rounded-xl shadow-glow-brand hover:brightness-110 transition-all text-body-sm"
          >
            <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share on WhatsApp
          </a>
          <div className="text-caption text-ink-tertiary mt-3">
            Your code: <span className="font-mono text-ink-primary">{myCode}</span>
          </div>
        </section>
      )}

      {/* Sticky save bar — always in reach without scrolling to bottom */}
      <div className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] md:bottom-4 left-4 right-4 z-30 flex items-center justify-center pointer-events-none">
        <div className={`pointer-events-auto flex items-center gap-2 rounded-2xl border backdrop-blur-xl px-3 py-2 shadow-2xl transition-all duration-200 ${
          saved
            ? "bg-ng-green/15 border-ng-green/40"
            : dirty
              ? "bg-surface-raised/95 border-outline-strong"
              : "bg-surface-raised/80 border-outline-subtle opacity-90"
        }`}>
          <button
            onClick={submit}
            disabled={!dirty && !saved}
            className={`motion-press px-4 py-2.5 rounded-xl font-semibold text-body-sm transition-all min-h-[44px] ${
              saved
                ? "bg-ng-green/15 text-ds-accent"
                : dirty
                  ? "bg-gradient-brand text-white shadow-glow-brand hover:brightness-110"
                  : "bg-surface-hover text-ink-tertiary"
            }`}
          >
            {saved ? "Saved" : dirty ? "Save preferences" : "No changes"}
          </button>
          <Link
            href="/picks"
            className="hidden sm:inline-flex items-center gap-1 text-caption text-ink-tertiary hover:text-ink-primary px-2 py-2 min-h-[44px]"
          >
            See picks →
          </Link>
        </div>
      </div>
      {/* Account deletion.
          Google Play requires an in-app path for any app with accounts, and
          the NDPR requires it regardless of platform. The copy names what is
          kept and why: a "delete my account" that quietly retained payment
          records would be a promise we do not keep. */}
      {user?.email && (
        <section className="mt-10 rounded-ds-md border border-danger/40 bg-danger/5 p-5">
          <h2 className="font-display text-h2 font-bold text-ink-primary">Delete my account</h2>
          <p className="mt-2 text-body-sm text-ink-secondary leading-relaxed">
            This removes your account, saved slips and preferences, and strips your
            email from everything else we hold. Payment receipts are kept for seven
            years because tax law requires it &mdash; de-identified, so they are no
            longer linked to you. This cannot be undone.
          </p>
          <label className="mt-4 block text-ds-sm text-ink-secondary">
            Type <b className="text-ink-primary">DELETE</b> to confirm
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              className="mt-1 w-full rounded-ds-md border border-ds-border bg-ds-base px-3 py-2 text-ds-fg"
              placeholder="DELETE"
              autoComplete="off"
            />
          </label>
          {deleteError && <p className="mt-2 text-ds-sm text-danger">{deleteError}</p>}
          <button
            type="button"
            disabled={confirmText !== "DELETE" || deleting}
            onClick={async () => {
              setDeleting(true);
              setDeleteError(null);
              try {
                await api.deleteAccount();
                const { getSupabase } = await import("@/lib/supabase");
                await getSupabase()?.auth.signOut();
                router.replace("/?deleted=1");
              } catch (e) {
                setDeleteError(e instanceof Error ? e.message : "Could not delete the account.");
              } finally {
                setDeleting(false);
              }
            }}
            className="mt-4 min-h-[44px] px-5 rounded-ds-md bg-danger text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {deleting ? "Deleting…" : "Delete my account"}
          </button>
        </section>
      )}
    </div>
  );
}

function SummaryTile({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div>
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">{label}</div>
      <div className="font-display text-lg font-extrabold text-ink-primary mt-0.5 tabular-nums truncate">{value}</div>
      <div className="text-caption text-ink-tertiary mt-0.5">{hint}</div>
    </div>
  );
}
