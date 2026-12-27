"use client";

import { AlertTriangle, BarChart3, Check, ChevronDown, Goal, Lock, Plus, Stethoscope } from "lucide-react";
import { Children, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api, ApiUnreachableError, PredictLimitReachedError, PredictLoginRequiredError, type League, type Prediction,
         type Fixture, type FixtureList, type TeamForm, type H2H, type OpenMatch } from "@/lib/api";
import { eloFor, type EloPair } from "@/lib/elo";
import { FixturePicker, SelectedFixtureBar } from "@/components/predict/FixturePicker";
import { PredictionDisplay } from "@/components/predict/PredictionDisplay";
import { ReasoningPanel } from "@/components/predict/ReasoningPanel";
import { SlipTray } from "@/components/predict/SlipTray";
import { LeagueRecordCard } from "@/components/predict/LeagueRecordCard";
import { DomesticComparison, TableComparison } from "@/components/predict/TableComparison";
import { EUROPEAN_COMPETITIONS } from "../../../shared/leagueTable";
import { addToSlip, slipMatchKey, useSlip, type SlipLeg } from "@/lib/predictorSlip";
import { Button } from "@/components/ui/Button";
import { teamInjuries, goalscorerProbs, type InjuryEntry } from "@/lib/playerProps";
import { track } from "@vercel/analytics";
import { ANONYMOUS_PREDICTS_PER_DAY, FREE_PREDICTS_PER_DAY } from "@/lib/tiers";
import { useSession } from "@/lib/useSession";
import { authHeader } from "@/lib/supabase";
import { accountEntitlements, type AccountEntitlements } from "@/lib/entitlements";
import { planFrom, formatMonthly, formatNaira, weekPassFrom } from "@/lib/pricing";
import { usePricing } from "@/lib/usePricing";
import { DecisionPanel } from "@/components/DecisionPanel";
import { ScoreBreakdown, ScoreBreakdownLocked } from "@/components/predict/ScoreBreakdown";
import { LockedMarketsPreview } from "@/components/predict/LockedMarketsPreview";
import { ReferralNudge } from "@/components/referral/ReferralNudge";
import { SignupAtLimit } from "@/components/predict/SignupAtLimit";
import { FollowResult } from "@/components/predict/FollowResult";
import { decisionFromPrediction, decisionFromSearch, decisionHref, type DecisionContext } from "@/lib/decision";
import { markOnboardingStep } from "@/lib/onboarding";
import { trackUpgradeClick } from "@/lib/upgradeCta";

interface LimitInfo {
  tier: string;
  used_today: number;
  daily_limit: number;
  upgrade_url: string | null;
  upgrade_tier: string | null;
  upgrade_limit: number | null;
  message: string;
  allowance_scope: "daily" | "per_league" | "unlimited";
  allowance_league: string | null;
}

interface MeQuota {
  tier: string;
  tier_label: string;
  entitlements: AccountEntitlements;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

/**
 * How far ahead the fixture picker looks.
 *
 * Was 30, which quietly emptied the page every summer: European schedules are
 * drawn months ahead and the ingest already stores ~90 days, but late July sits
 * in the gap before mid-August kickoff, so most leagues had nothing inside a
 * 30-day window and reported themselves as having no fixtures at all.
 */
const FIXTURE_HORIZON_DAYS = 90;


export function Predictor({ compact = false }: { compact?: boolean }) {
  const { user } = useSession();
  const [leagues, setLeagues] = useState<League[]>([]);
  const pricing = usePricing();
  // Today's open match: one fixture whose every market a free reader sees.
  const [openMatch, setOpenMatch] = useState<OpenMatch | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.openMatch().then((m) => { if (!cancelled) setOpenMatch(m); });
    return () => { cancelled = true; };
  }, []);
  const [league, setLeague] = useState("E0");
  const [teams, setTeams] = useState<string[]>([]);
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [pred, setPred] = useState<Prediction | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limitInfo, setLimitInfo] = useState<LimitInfo | null>(null);
  // Reported by /predict on every success: how many of today's allowance are
  // spent, out of how many, for whichever ladder rung applies. Read from the
  // response that enforces it rather than counted here, so the two can never
  // disagree.
  const [quota, setQuota] = useState<{
    used: number; limit: number | null; anon: boolean; repeated: boolean;
    scope: "daily" | "per_league" | "unlimited"; league: string | null;
    grandfatheredUntil?: string | null;
  } | null>(null);
  // Shown once an anonymous visitor has spent their allowance: the moment the
  // product has been demonstrated and an account is worth something.
  const [signupPrompt, setSignupPrompt] = useState<{ used: number; limit: number; upgrade: number } | null>(null);
  const [injuries, setInjuries] = useState<{ home: InjuryEntry[]; away: InjuryEntry[] } | null>(null);
  const [scorers, setScorers] = useState<{ home: {name: string; prob: number; per90: number}[]; away: {name: string; prob: number; per90: number}[] } | null>(null);
  const [meQuota, setMeQuota] = useState<MeQuota | null>(null);
  const [invitedWelcome, setInvitedWelcome] = useState(false);
  // Phase 3: selection is now grounded in real scheduled fixtures.
  const [teamFilter, setTeamFilter] = useState("");
  const [fixtureList, setFixtureList] = useState<FixtureList | null>(null);
  const [fixturesLoading, setFixturesLoading] = useState(false);
  const [fixturesAttempt, setFixturesAttempt] = useState(0);
  const [fixture, setFixture] = useState<Fixture | null>(null);
  // Reasoning inputs — each independently nullable so a missing one is simply
  // not rendered rather than blocking the panel.
  const [homeForm, setHomeForm] = useState<TeamForm | null>(null);
  const [awayForm, setAwayForm] = useState<TeamForm | null>(null);
  const [h2h, setH2h] = useState<H2H | null>(null);
  const [elo, setElo] = useState<EloPair | null>(null);
  const [reasonLoading, setReasonLoading] = useState(false);
  const [handoff, setHandoff] = useState<DecisionContext | null>(null);
  const [handoffChecked, setHandoffChecked] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  // League metadata arrives independently from its fixture response. Keep a
  // stable scope key so a late /leagues response cannot clear a fixture that
  // the AI Picks handoff has already selected.
  const fixtureScopeRef = useRef("");

  // One retry, then say so. The rail used to sit on its skeleton forever when
  // /leagues failed or came back empty: the error was swallowed.
  const [leaguesFailed, setLeaguesFailed] = useState(false);
  const loadLeagues = useCallback((attempt = 0) => {
    setLeaguesFailed(false);
    api.leagues()
      .then((list) => {
        if (list.length) { setLeagues(list); return; }
        throw new Error("empty");
      })
      .catch(() => {
        if (attempt === 0) window.setTimeout(() => loadLeagues(1), 1500);
        else setLeaguesFailed(true);
      });
  }, []);
  useEffect(() => { loadLeagues(); }, [loadLeagues]);

  // A Silver/Gold wall belongs to one league only. Moving to another league
  // starts its independent allowance, so do not leave the previous league's
  // countdown or paywall on screen. Anonymous/Free walls remain because
  // their allowance is global.
  useEffect(() => {
    setQuota(null);
    setLimitInfo((current) => current?.allowance_scope === "per_league" ? null : current);
  }, [league]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const incoming = decisionFromSearch(params);
    if (incoming) {
      setHandoff(incoming);
      setLeague(incoming.league);
    }
    setHandoffChecked(true);
    const invited = Boolean(params.get("ref")) || params.get("welcome") === "match-predictor";
    setInvitedWelcome(invited);
    if (invited) track("invited_match_predictor_view", {});
  }, []);

  useEffect(() => {
    if (compact) return;
    const onPop = () => {
      const incoming = decisionFromSearch(new URLSearchParams(window.location.search));
      setPred(null); setError(null); setInjuries(null); setScorers(null);
      if (incoming) {
        setFixture(null);
        setHandoff(incoming);
        setLeague(incoming.league);
      } else {
        setFixture(null);
        setHandoff(null);
        setHandoffError(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [compact]);

  // Pre-submit quota check — fetch once when the user is known, and re-fetch
  // after each successful predict so the counter stays accurate.
  useEffect(() => {
    if (!user?.email) { setMeQuota(null); return; }
    const em = user.email;
    authHeader().then((h) => fetch(`${API_BASE}/me?email=${encodeURIComponent(em)}`, { cache: "no-store", headers: h }))
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        const entitlements = accountEntitlements(d?.entitlements);
        if (d && entitlements) setMeQuota({
          tier: d.tier,
          tier_label: d.tier_label,
          entitlements,
        });
      })
      .catch(() => {});
  }, [user?.email, pred]);
  useEffect(() => {
    if (!league) return;
    let cancelled = false;
    // Don't try to load teams for placeholder leagues — no data exists yet.
    const meta = leagues.find((l) => l.code === league);
    if (meta?.coming_soon) {
      setTeams([]); setHome(""); setAway("");
      return () => { cancelled = true; };
    }
    api.teams(league).then((t) => {
      if (cancelled) return;
      setTeams(t);
      setHome(t[0] || "");
      setAway(t[1] || "");
      // A team filter from the previous league cannot survive the switch. The
      // <select> silently falls back to "All teams" when the held value isn't
      // among the new options, so the control claimed no filter while state
      // still carried one — that is how La Liga ended up reporting "no
      // fixtures for Bayern Munich".
      setTeamFilter((prev) => (prev && t.includes(prev) ? prev : ""));
    }).catch(() => {
      if (!cancelled) { setTeams([]); setTeamFilter(""); }
    });
    return () => { cancelled = true; };
  }, [league, leagues]);

  // Load real fixtures whenever the league or team filter changes. Clearing
  // the selection is deliberate: a fixture from the previous league must never
  // stay pinned while a different competition's list is on screen.
  useEffect(() => {
    if (!league) return;
    let cancelled = false;
    const scope = `${league}\u0000${teamFilter}`;
    const scopeChanged = fixtureScopeRef.current !== scope;
    fixtureScopeRef.current = scope;
    const meta = leagues.find((l) => l.code === league);
    if (meta?.coming_soon) {
      setFixtureList(null);
      if (scopeChanged) { setFixture(null); setPred(null); }
      return () => { cancelled = true; };
    }
    setFixturesLoading(true);
    if (scopeChanged) {
      setFixtureList(null);
      setFixture(null);
      setPred(null);
    }
    api.fixtures({ league, team: teamFilter || undefined, days: FIXTURE_HORIZON_DAYS })
      .then((next) => { if (!cancelled) setFixtureList(next); })
      .finally(() => { if (!cancelled) setFixturesLoading(false); });
    return () => { cancelled = true; };
  }, [league, teamFilter, leagues, fixturesAttempt]);

  const selectedMeta = leagues.find((l) => l.code === league);
  const isComingSoon = !!selectedMeta?.coming_soon;
  const availableLeagues = leagues.filter((l) => !l.coming_soon);
  const upcomingLeagues = leagues.filter((l) => l.coming_soon);
  // Trained, but we hold no published schedule. Hiding these lost a league the
  // model can price perfectly well, purely because the picker was rebuilt
  // fixture-first. They keep team-vs-team selection instead — the pairing
  // isn't a confirmed fixture, which the result says plainly. Leagues that DO
  // have a schedule stay fixture-only, so this doesn't reopen inventing
  // matchups across the whole product.
  const isScheduleless = selectedMeta?.has_fixtures === false;
  const pairReady = !!home && !!away && home !== away;

  // Select the exact fixture carried from AI Picks once its league schedule
  // arrives. This does not auto-run the model or consume an allowance.
  useEffect(() => {
    if (!handoff || handoff.league !== league) return;
    if (fixtureList?.fixtures?.length) {
      const wantedDate = handoff.date?.slice(0, 10);
      const sameTeams = fixtureList.fixtures.filter((row) =>
        row.home === handoff.home && row.away === handoff.away,
      );
      // Prefer the exact day carried by the pick. If the schedule feed later
      // adds a kickoff time or shifts its timezone representation, one unique
      // home/away fixture is still authoritative enough to open directly.
      const match = sameTeams.find((row) =>
        !wantedDate || row.date.slice(0, 10) === wantedDate,
      ) ?? (sameTeams.length === 1 ? sameTeams[0] : undefined);
      if (match) {
        setFixture(match);
        setHome(match.home);
        setAway(match.away);
        setHandoffError(null);
        setHandoff(null);
        return;
      }
    }
    if (isScheduleless && teams.includes(handoff.home) && teams.includes(handoff.away)) {
      setHome(handoff.home);
      setAway(handoff.away);
      setHandoffError(null);
      setHandoff(null);
      return;
    }
    if (!fixturesLoading && fixtureList?.league === league) {
      setHandoffError(fixtureList.unavailable
        ? `We couldn't load this competition's matches, so ${handoff.home} v ${handoff.away} can't open yet. Wait a minute, then try again.`
        : `${handoff.home} v ${handoff.away} is no longer in this competition's upcoming schedule.`,
      );
    }
  }, [fixtureList, fixturesLoading, handoff, isScheduleless, league, teams]);

  // Reasoning inputs for whichever pairing is on screen — a chosen fixture, or
  // a hand-picked pair in a league with no schedule. Each settles independently
  // so one failure (e.g. a league with no Elo export) doesn't blank the panel.
  //
  // The isScheduleless guard matters: home/away default to the first two teams
  // in the dropdown, so without it every league change would fetch form, H2H
  // and Elo for a pairing the user never asked for.
  const pairHome = fixture ? fixture.home : isScheduleless ? home : "";
  const pairAway = fixture ? fixture.away : isScheduleless ? away : "";
  // National teams have no league table. European ties compare each club in its
  // own league, since the two sides rarely share one.
  // Unknown metadata shows nothing rather than asking for a table that may not
  // exist.
  const leagueRecord = pairHome && pairAway && selectedMeta && !isComingSoon
    ? <LeagueRecordCard key={`record-${league}`} league={league} /> : null;
  const tableComparison = pairHome && pairAway && pairHome !== pairAway
    && selectedMeta && !isComingSoon
    ? EUROPEAN_COMPETITIONS.has(league)
      ? <DomesticComparison key={`${pairHome}|${pairAway}`} home={pairHome} away={pairAway} />
      : !selectedMeta.elo_only
        ? <TableComparison key={league} league={league} home={pairHome} away={pairAway} /> : null
    : null;
  useEffect(() => {
    if (!pairHome || !pairAway || pairHome === pairAway) {
      setHomeForm(null); setAwayForm(null); setH2h(null); setElo(null);
      return;
    }
    let cancelled = false;
    setReasonLoading(true);
    Promise.allSettled([
      api.teamForm(league, pairHome),
      api.teamForm(league, pairAway),
      api.h2h(league, pairHome, pairAway),
      eloFor(league, pairHome, pairAway),
    ]).then(([hf, af, hh, el]) => {
      if (cancelled) return;
      setHomeForm(hf.status === "fulfilled" ? hf.value : null);
      setAwayForm(af.status === "fulfilled" ? af.value : null);
      setH2h(hh.status === "fulfilled" ? hh.value : null);
      setElo(el.status === "fulfilled" ? el.value : null);
    }).finally(() => { if (!cancelled) setReasonLoading(false); });
    return () => { cancelled = true; };
  }, [pairHome, pairAway, league]);

  async function predict(target: Fixture | null = fixture) {
    // Two ways in: a scheduled fixture, or a hand-picked pairing in a league
    // we have no schedule for. A tap passes its fixture in directly, since
    // the state set in the same handler has not landed yet.
    const h = target ? target.home : home;
    const a = target ? target.away : away;
    if (!h || !a) { setError("Choose a fixture first."); return; }
    if (h === a) { setError("Pick two different teams."); return; }
    // No client-side refusal for signed-out visitors any more. The server
    // grants anonymous callers a small daily allowance and counts it against a
    // hashed IP, so blocking here would hide the product from exactly the
    // people it needs to convince.
    setLoading(true); setError(null); setLimitInfo(null); setInjuries(null); setScorers(null);
    try {
      const p = await api.predict({
        league,
        home: h,
        away: a,
        email: user?.email,
        neutral_site: Boolean(target?.neutral_site),
      });
      setPred(p);
      markOnboardingStep("predictor");
      const anyP = p as unknown as Record<string, unknown>;
      setQuota({
        used: Number(anyP.used_today ?? 0),
        limit: typeof anyP.daily_limit === "number" ? Number(anyP.daily_limit) : null,
        anon: Boolean(anyP.anonymous),
        repeated: Boolean(anyP.already_counted),
        scope: anyP.allowance_scope === "per_league" || anyP.allowance_scope === "unlimited"
          ? anyP.allowance_scope : "daily",
        league: typeof anyP.allowance_league === "string" ? anyP.allowance_league : null,
        grandfatheredUntil: typeof anyP.grandfathered_until === "string" ? anyP.grandfathered_until : null,
      });
      track("prediction_detail_view", {
        league,
        anonymous: !user?.email,
        prediction_number: Number(anyP.used_today ?? 0),
      });
      // Player-props panels only meaningful for EPL (only league we have data for)
      if (league === "E0") {
        const [inj, sc] = await Promise.all([
          teamInjuries(h, a),
          // Only reached for E0, which always has Poisson lambdas; the
          // fallbacks satisfy the nullable type without inventing a rate.
          goalscorerProbs(h, a, p.lambda_home ?? undefined, p.lambda_away ?? undefined),
        ]);
        setInjuries(inj);
        setScorers(sc);
      }
    } catch (e) {
      if (e instanceof PredictLoginRequiredError) {
        // Not a wall — the end of a trial. The visitor has seen the product
        // work; the account is the next step, not the entry fee.
        setSignupPrompt({ used: e.usedToday, limit: e.dailyLimit, upgrade: e.upgradeLimit });
        track("account_prompt_shown", { reason: "anon_limit_reached" });
      } else if (e instanceof PredictLimitReachedError) {
        track("free_limit_reached", { tier: e.tier, limit: e.daily_limit });
        setLimitInfo({
          tier: e.tier,
          used_today: e.used_today,
          daily_limit: e.daily_limit,
          upgrade_url: e.upgrade_url,
          upgrade_tier: e.upgrade_tier,
          upgrade_limit: e.upgrade_limit,
          message: e.server_message,
          allowance_scope: e.allowance_scope,
          allowance_league: e.allowance_league,
        });
      } else if (e instanceof ApiUnreachableError) {
        // Its own branch so the reader gets a sentence they can act on
        // instead of the browser's raw "Load failed", and so a connection
        // problem is never mistaken for the model refusing the fixture.
        setError(e.message);
      } else {
        setError(e instanceof Error ? e.message : "Prediction failed.");
      }
    } finally { setLoading(false); }
  }

  // One tap opens a match: tapping a fixture IS the request, so it runs the
  // model at once. It used to stop at a second screen with its own Predict
  // button. A match arriving by link (AI Picks, a shared URL, a refresh) is
  // still only selected, with one button, so a link never spends an
  // allowance the reader did not choose to spend.
  //
  // On /predict each opened match gets its own address, so refresh, Back and
  // sharing all work. The homepage copy keeps the homepage URL.
  function openFixture(f: Fixture) {
    setFixture(f); setPred(null); setError(null); setLimitInfo(null);
    if (!compact) {
      const href = decisionHref("/predict", {
        league, leagueName: selectedMeta?.name, date: f.date,
        home: f.home, away: f.away, source: "predictor",
      });
      window.history.pushState({ bankeraiPredict: true }, "", href);
    }
    scrollToTool();
    void predict(f);
  }

  function clearFixture() {
    setFixture(null); setPred(null); setError(null); setInjuries(null); setScorers(null);
    if (compact || !new URLSearchParams(window.location.search).get("ctx")) return;
    // Back to the list we pushed from, or drop the match from an address we
    // arrived on (an AI Picks link), without adding a history entry.
    if (window.history.state?.bankeraiPredict) window.history.back();
    else window.history.replaceState(window.history.state, "", "/predict");
  }

  function scrollToTool() {
    requestAnimationFrame(() => {
      document.getElementById("match-predictor-tool")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  return (
    <div
      className={
        compact
          // Embedded in the homepage, which already applies max-w-6xl and its
          // own padding. Keeping max-w-3xl here put a 768px column inside a
          // 1152px page — fine on a phone, a narrow strip stranded in the
          // middle of a desktop window.
          ? "space-y-5"
          : "max-w-3xl mx-auto px-4 py-8 space-y-5"
      }
    >
      {invitedWelcome && !fixture && (
        <section
          aria-labelledby="invited-predictor-title"
          className="rounded-ds-lg border border-ds-accent/35 bg-gradient-glow p-5 sm:p-6"
        >
          <p className="text-ds-xs font-bold uppercase tracking-widest text-ds-accent">
            You&apos;ve been invited
          </p>
          <h2 id="invited-predictor-title" className="mt-2 font-display text-ds-xl font-bold text-ds-fg">
            Start with BankerAI&apos;s Match Predictor
          </h2>
          <p className="mt-2 max-w-2xl text-ds-sm leading-relaxed text-ds-muted">
            Choose a real scheduled fixture and compare the model&apos;s win, draw and loss probabilities,
            fair odds and likely scoreline. Use that evidence alongside your own knowledge to make your
            decision—BankerAI does not place bets or guarantee outcomes.
          </p>
          <ul className="mt-4 grid gap-2 text-ds-sm text-ds-fg sm:grid-cols-3">
            <li className="rounded-ds-md border border-ds-border bg-ds-raised px-3 py-2">Pick the match you care about</li>
            <li className="rounded-ds-md border border-ds-border bg-ds-raised px-3 py-2">Compare probability with fair odds</li>
            <li className="rounded-ds-md border border-ds-border bg-ds-raised px-3 py-2">Try {ANONYMOUS_PREDICTS_PER_DAY} analyses without an account</li>
          </ul>
          <a
            href="#match-predictor-tool"
            className="mt-4 inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg hover:brightness-[1.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60"
          >
            Choose a match <span className="ml-2" aria-hidden="true">↓</span>
          </a>
        </section>
      )}


      {/* Visible on the homepage too.
      
          This was sr-only when embedded, because it sat directly under a
          product header reading "Today's AI football predictions" and said
          nearly the same thing twice. That header has since been replaced by
          the original hero copy, so nothing announces this section any more —
          the page went straight from a pick card into "CHOOSE A LEAGUE" with
          no heading at all.
      
          Embedded it is an h2, since the hero owns the h1. And it carries the
          free allowance, which the removed header used to state: it belongs
          beside the tool it actually governs rather than at the top of a page. */}
      <header id="match-predictor-tool" className="scroll-mt-24">
        {compact ? (
          <h2 className="text-ds-lg font-bold text-ds-fg">Choose the match you want to check</h2>
        ) : (
          <h1 className="font-display text-ds-xl font-bold text-ds-fg">Match predictor</h1>
        )}
        {!fixture && <p className="mt-1 text-ds-sm text-ds-muted">
          {isScheduleless
            ? "Choose two teams and we'll run the numbers."
            : "Tap a match to see the chance of each result, fair odds and why the model leans that way."}
          {compact && !user?.email && (
            <>
              {" "}
              <span className="text-ds-accent font-medium">
                Try {ANONYMOUS_PREDICTS_PER_DAY} without signing up.
              </span>
            </>
          )}
        </p>}
      </header>

      {/* The chosen fixture stays pinned while everything below is read or
          re-run, so the user can never lose track of which match this is. */}
      {fixture && (
        <SelectedFixtureBar
          fixture={fixture}
          leagueName={selectedMeta?.name || league}
          flag={selectedMeta?.flag}
          onChange={clearFixture}
        />
      )}

      {!fixture && !handoffChecked && (
        <div
          role="status"
          className="rounded-ds-md border border-ds-border bg-ds-raised px-4 py-4 text-ds-sm text-ds-muted"
        >
          Preparing Match Predictor…
        </div>
      )}

      {!fixture && handoffChecked && handoff && !handoffError && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-ds-md border border-ds-accent/35 bg-ds-accent/10 px-4 py-4"
        >
          <p className="text-ds-xs font-bold uppercase tracking-widest text-ds-accent">
            Opening selected match
          </p>
          <p className="mt-1 text-ds-base font-semibold text-ds-fg">
            {handoff.home} <span className="font-normal text-ds-subtle">v</span> {handoff.away}
          </p>
        </div>
      )}

      {!fixture && handoffChecked && handoff && handoffError && (
        <div
          role="alert"
          className="rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 px-4 py-4"
        >
          <p className="text-ds-sm text-ds-fg">{handoffError}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {fixtureList?.unavailable && (
              <Button
                variant="primary"
                size="md"
                onClick={() => { setHandoffError(null); setFixtureList(null); setFixturesAttempt((n) => n + 1); }}
              >
                Try again
              </Button>
            )}
            <Button
              variant="secondary"
              size="md"
              onClick={() => { setHandoff(null); setHandoffError(null); }}
            >
              Choose another fixture
            </Button>
          </div>
        </div>
      )}

      {/* Pre-submit allowance banner. The server owns the count and cap. */}
      {meQuota && !fixture && (() => {
        const predictor = meQuota.entitlements.predictor;
        const isPerLeague = predictor.scope === "per_league";
        const isUnlimited = predictor.scope === "unlimited";
        const used = predictor.used_today ?? 0;
        const left = predictor.daily_limit == null
          ? null : Math.max(0, predictor.daily_limit - used);
        const exhausted = !isPerLeague && !isUnlimited && left === 0;
        const nextTier = meQuota.tier === "silver" ? "gold" : meQuota.tier === "gold" ? "diamond" : meQuota.tier === "diamond" ? null : "silver";
        return (
          <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border text-body-sm ${
            exhausted
              ? "bg-danger/10 border-danger/40 text-danger"
              : left === 1
                ? "bg-gold/10 border-gold/40 text-ds-warn"
                : "bg-ng-green/10 border-ng-green/30 text-ink-primary"
          }`}>
            <div>
              <b className="font-semibold">{meQuota.tier_label} plan</b>
              <span className="opacity-80"> · </span>
              {isUnlimited
                ? <>Unlimited Match Predictor analyses.</>
                : isPerLeague
                  ? <><b>{predictor.per_league_limit ?? predictor.daily_limit}</b> unique match analyses per league, per day.</>
                  : exhausted
                ? <>Daily allowance reached — resets at 00:00 UTC.</>
                : <><b>{left}</b> of {predictor.daily_limit} unique match analys{predictor.daily_limit === 1 ? "is" : "es"} left today.</>}
            </div>
            {nextTier && <Link
              href={`/subscribe/${nextTier}`}
              className="inline-flex min-h-11 items-center text-caption bg-gradient-brand text-white px-3 rounded-lg font-semibold hover:brightness-110 transition-all"
            >Upgrade to {nextTier[0].toUpperCase() + nextTier.slice(1)}</Link>}
          </div>
        );
      })()}

      {!fixture && handoffChecked && !handoff && (
        <FixturePicker
          leagues={availableLeagues}
          league={league}
          onLeague={setLeague}
          teams={teams}
          team={teamFilter}
          onTeam={setTeamFilter}
          list={fixtureList}
          horizonDays={FIXTURE_HORIZON_DAYS}
          scheduleless={isScheduleless}
          home={home}
          away={away}
          onHome={(v) => { setHome(v); setPred(null); setError(null); }}
          onAway={(v) => { setAway(v); setPred(null); setError(null); }}
          loading={fixturesLoading}
          onSelect={openFixture}
          selected={fixture}
          pageSize={compact ? 6 : 10}
          leaguesFailed={leaguesFailed}
          onRetryLeagues={() => loadLeagues(1)}
          onRetryFixtures={() => setFixturesAttempt((n) => n + 1)}
        />
      )}


      {fixture && !pred && !loading && !signupPrompt && !limitInfo && (
        <div className="space-y-2">
          <Button variant="primary" size="lg" fullWidth onClick={() => predict()}>
            {error ? "Try again" : `Show the prediction`}
          </Button>
          {!error && (
            <p className="text-center text-ds-xs text-ds-subtle">
              {openMatch && !["silver", "gold", "diamond"].includes(String(meQuota?.tier ?? "").toLowerCase())
                && league === openMatch.league && fixture.home === openMatch.home && fixture.away === openMatch.away
                ? <>Today&apos;s open match: it&apos;s free to open and shows every market.</>
                : <>Opening a match uses one of today&apos;s checks. Reopening one you have already checked today is free.</>}
            </p>
          )}
        </div>
      )}

      {fixture && loading && <ResultSkeleton />}

      {/* Team-vs-team flow: no fixture to pin, so the button drives off the
          chosen pair. Disabled until two different teams are picked. */}
      {isScheduleless && !pred && (
        <Button
          variant="primary"
          size="lg"
          fullWidth
          onClick={() => predict()}
          disabled={loading || !pairReady}
        >
          {loading
            ? "Running the model…"
            : pairReady
                ? `Predict ${home} v ${away}`
                : "Choose two teams"}
        </Button>
      )}

      {/* Team-vs-team flow has no SelectedFixtureBar, so this is the only way
          back to the picker once a result is on screen. */}
      {isScheduleless && pred && (
        <Button
          variant="secondary"
          size="md"
          fullWidth
          onClick={() => {
            setPred(null); setError(null); setInjuries(null); setScorers(null);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        >
          ← Pick two different teams
        </Button>
      )}

      {/* Before the prediction is opened, and when today's allowance is spent,
          the table is still there to compare. */}
      {!pred && !loading && (fixture || pairReady) && <>{leagueRecord}{tableComparison}</>}

      {isComingSoon && (
        <div className="rounded-ds-md border border-ds-warn/40 bg-ds-warn/10 px-4 py-3 text-ds-sm text-ds-fg">
          <b>{selectedMeta?.name}</b> isn&apos;t live yet — vote for it in the feedback form.
        </div>
      )}
      {error && <div role="alert" data-predict-error className="rounded-ds-md border border-danger/40 bg-danger/10 px-4 py-3 text-ds-sm text-ds-fg">{error}</div>}



      {/* An anonymous visitor has spent their allowance. They have now seen the
          product work twice, which is the only moment an account is genuinely
          worth something to them. */}
      {signupPrompt && (
        <SignupAtLimit
          limit={signupPrompt.limit}
          perDay={signupPrompt.upgrade || FREE_PREDICTS_PER_DAY}
          next={invitedWelcome
            ? "/predict?welcome=match-predictor"
            : fixture
              ? `/predict?ctx=1&league=${encodeURIComponent(league)}&home=${encodeURIComponent(fixture.home)}&away=${encodeURIComponent(fixture.away)}`
              : "/predict"}
        />
      )}

      {limitInfo && (
        <div className="mt-6 card p-8 border-2 border-dashed border-ng-green/40 bg-gradient-glow text-center space-y-4 animate-slide-up">
          <div className="text-5xl"><Lock size={16} strokeWidth={2} aria-hidden="true" /></div>
          <h2 className="font-display text-h1 font-bold text-ink-primary">
            You&apos;ve used all {limitInfo.daily_limit} match analyses
            {limitInfo.allowance_scope === "per_league"
              ? ` in ${selectedMeta?.name || limitInfo.allowance_league || league} today`
              : " today"}
          </h2>
          <p className="text-ink-secondary text-body-sm max-w-md mx-auto">
            {limitInfo.message || `Your ${limitInfo.tier} allowance resets at 00:00 UTC.`}
          </p>
          <div className="pt-2 flex flex-wrap gap-2 justify-center">
            {limitInfo.upgrade_url && limitInfo.upgrade_tier && <Link
              href={limitInfo.upgrade_url}
              onClick={() => {
                track("checkout_started", { from: "predict_paywall", tier: limitInfo.upgrade_tier!.toLowerCase() });
                trackUpgradeClick({ placement: "predict_limit", plan: "month", tier: limitInfo.upgrade_tier!.toLowerCase(), email: user?.email });
              }}
              className="bg-gradient-brand text-white font-semibold px-5 py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
            >
              Upgrade to {limitInfo.upgrade_tier} · {pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, limitInfo.upgrade_tier.toLowerCase() as "silver" | "gold" | "diamond").price)}
            </Link>}
            {limitInfo.upgrade_tier && (() => {
              const tierKey = limitInfo.upgrade_tier.toLowerCase() as "silver" | "gold" | "diamond";
              const week = weekPassFrom(pricing, tierKey);
              return week ? (
                <Link
                  href={`/subscribe/${tierKey}?plan=week`}
                  onClick={() => {
                    track("checkout_started", { from: "predict_paywall_week", tier: tierKey });
                    trackUpgradeClick({ placement: "predict_limit", plan: "week", tier: tierKey, email: user?.email });
                  }}
                  className="inline-flex min-h-11 items-center border border-ng-green/40 text-ink-primary font-semibold px-5 rounded-lg hover:bg-surface-hover transition-colors"
                >
                  {formatNaira(week.price)} for {week.days} days
                </Link>
              ) : null;
            })()}
            <Link
              href="/pricing"
              onClick={() => track("pricing_viewed", { from: "predict_paywall" })}
              className="border border-outline-strong text-ink-primary font-semibold px-5 py-3 rounded-lg hover:bg-surface-hover transition-colors"
            >
              Compare all tiers
            </Link>
          </div>
          <div className="text-caption text-ink-tertiary">
            Allowances reset daily at 00:00 UTC. Reopening the same fixture does not use another slot.
          </div>
        </div>
      )}

      {pred && (
        <div className="mt-6 space-y-6">
          {pred.is_sample && (
            <div className="bg-gold/10 border border-gold/40 text-ds-warn text-sm px-4 py-3 rounded-lg">
              <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" /> <b>Sample prediction</b> — no cached data for{" "}
              <b>{pred.home}</b> vs <b>{pred.away}</b> right now. These numbers
              are illustrative. Try a different matchup for a real prediction.
            </div>
          )}

          {/* The pairing was typed, not taken from a schedule. The model output
              is as real as any other, but the match may not be scheduled — the
              distinction the fixture-first flow exists to keep. */}
          {isScheduleless && (
            <div className="rounded-ds-md border border-ds-border bg-ds-raised px-4 py-3 text-ds-sm text-ds-muted">
              <b className="text-ds-fg">Unscheduled pairing.</b> We hold no
              published schedule for {selectedMeta?.name}, so you picked these
              teams yourself — this may not be a real upcoming fixture. The
              rating behind it is the league&apos;s full match history.
            </div>
          )}

          {/* Cold start: a side with no matches in this competition was rated
              from the division it came up from. The numbers below look exactly
              like a grounded prediction, so the caveat has to be adjacent to
              them rather than tucked away. */}
          {!!pred.provisional_teams?.length && (
            <div className="rounded-ds-md border border-ds-border bg-ds-raised px-4 py-3 text-ds-sm text-ds-muted">
              <b className="text-ds-fg">Provisional prediction.</b>{" "}
              {pred.provisional_teams.join(" and ")}{" "}
              {pred.provisional_teams.length > 1 ? "have" : "has"} not played in this
              competition yet, so {pred.provisional_teams.length > 1 ? "their" : "its"}{" "}
              rating is carried over from last season&apos;s division and adjusted.
              Treat this as an estimate — it is excluded from the daily picks for
              the same reason, and firms up after a few matches.
            </div>
          )}

          <PredictionDisplay
            fixture={fixture}
            leagueName={selectedMeta?.name || league}
            pred={pred}
          />

          {leagueRecord}
          {tableComparison}

          <FollowResult
            pred={pred}
            signedIn={Boolean(user)}
            returnTo={`/predict?ctx=1&league=${encodeURIComponent(pred.league)}&home=${encodeURIComponent(pred.home)}&away=${encodeURIComponent(pred.away)}`}
          />

          <DecisionPanel
            key={`${pred.league}|${pred.home}|${pred.away}|${fixture?.date ?? ""}`}
            context={(() => {
              const context = decisionFromPrediction(
                pred,
                fixture?.date,
                selectedMeta?.name || league,
              );
              if (fixture) {
                const book: Record<string, number | undefined> = {
                  H: fixture.book_home || undefined,
                  D: fixture.book_draw || undefined,
                  A: fixture.book_away || undefined,
                };
                context.bookmakerOdds = context.pickLabel ? book[context.pickLabel] : undefined;
                context.outcomes = context.outcomes?.map((row) => ({ ...row, bookmakerOdds: book[row.label] }));
              }
              return context;
            })()}
          />

          <ReasoningPanel
            homeName={pred.home}
            awayName={pred.away}
            homeForm={homeForm}
            awayForm={awayForm}
            h2h={h2h}
            elo={elo}
            loading={reasonLoading}
            eloOnly={!!pred?.elo_only}
            modelKind={pred.model_kind}
          />

          {/* The invite link where the product has just been useful: a
              signed-in member's third (or later) analysis today. */}
          {!!user && (meQuota?.entitlements.predictor.used_today ?? 0) >= 3 && (
            <ReferralNudge placement="predictor" />
          )}

          {/* Correct-score distribution kept — top_scores is confirmed data.
              Empty on the Elo path, where no scoreline distribution exists;
              a heading with nothing under it reads as a failed load. */}
          {pred.top_scores.length > 0 && (
          <section>
            <h2 className="text-ds-sm font-semibold text-ds-fg mb-2">Most likely scorelines</h2>
            <div className="grid grid-cols-5 gap-2">
              {pred.top_scores.map((sc) => (
                <div key={`${sc.h}-${sc.a}`}
                     className="rounded-ds-md border border-ds-border bg-ds-raised p-3 text-center">
                  <div className="text-ds-base font-bold tabular-nums text-ds-fg">{sc.h}–{sc.a}</div>
                  <div className="text-ds-xs text-ds-subtle tabular-nums">{pct(sc.p)}</div>
                </div>
              ))}
            </div>
          </section>
          )}

          {/* Diamond: the full grid behind the scorelines above. The server
              sends it only to a verified Diamond caller; everyone else with a
              scoreline distribution sees what it is and where it lives. */}
          {pred.score_breakdown ? (
            <ScoreBreakdown breakdown={pred.score_breakdown} home={pred.home} away={pred.away} />
          ) : pred.score_breakdown_locked && pred.top_scores.length > 0 ? (
            <ScoreBreakdownLocked />
          ) : null}

          {/* --- EPL-only: injuries + goalscorers ------------------------ */}
          {/* Folded: open, the two sections put the markets grid about three
              phone screens below the result. Neither is an input to it. */}
          {injuries && (injuries.home.length > 0 || injuries.away.length > 0) && (
            <details className="group/inj">
              <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-3 text-lg font-semibold">
                <span><Stethoscope size={16} strokeWidth={2} aria-hidden="true" /> Injury &amp; suspension watch</span>
                <ChevronDown size={16} className="shrink-0 transition-transform duration-ds group-open/inj:rotate-180" aria-hidden="true" />
              </summary>
              <div className="grid md:grid-cols-2 gap-3">
                <InjuryList title={pred.home} list={injuries.home} />
                <InjuryList title={pred.away} list={injuries.away} />
              </div>
              <div className="text-ds-subtle text-xs mt-2">
                Availability context from the FPL API. It is not an input to
                the prediction above.
              </div>
            </details>
          )}

          {scorers && (scorers.home.length > 0 || scorers.away.length > 0) && (
            <details className="group/sc">
              <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-3 text-lg font-semibold">
                <span><Goal size={16} strokeWidth={2} aria-hidden="true" /> Anytime goalscorer probability</span>
                <ChevronDown size={16} className="shrink-0 transition-transform duration-ds group-open/sc:rotate-180" aria-hidden="true" />
              </summary>
              <div className="grid md:grid-cols-2 gap-3">
                <ScorerList title={pred.home} list={scorers.home} />
                <ScorerList title={pred.away} list={scorers.away} />
              </div>
              <div className="text-ds-subtle text-xs mt-2">
                Poisson goalscorer estimate — per-90 rate × expected minutes ×
                team goal-expectation factor. Excludes players marked unavailable
                in the scorer dataset.
              </div>
            </details>
          )}

          {/* Full market list — Silver+ only. Free tier gets a locked teaser. */}
          {pred.markets_locked ? (
            <LockedMarketsPreview
              home={pred.home}
              away={pred.away}
              openMatch={openMatch}
              isOpenMatch={Boolean(openMatch && openMatch.league === pred.league
                && openMatch.home === pred.home && openMatch.away === pred.away)}
              priceLabel={pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "silver").price)}
            />
          ) : (
            <>
            {pred.open_match && (
              <div className="card border border-ng-green/40 p-4 text-body-sm text-ink-secondary" role="note">
                <b className="text-ink-primary">Today&apos;s open match.</b> Every market below is showing
                free, and this match doesn&apos;t use your daily checks. Silver shows this for every match.{" "}
                <Link href="/subscribe/silver" className="font-semibold text-ng-green underline-offset-2 hover:underline">
                  Unlock all markets · {pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "silver").price)}
                </Link>
              </div>
            )}
            {pred.first_look && !pred.open_match && (
              <div className="card border border-ng-green/40 p-4 text-body-sm text-ink-secondary" role="note">
                <b className="text-ink-primary">Your first match, fully open.</b> Every market below is
                showing free so you can see what a paid plan gives you. From your next match they come
                with Silver.{" "}
                <Link href="/subscribe/silver" className="font-semibold text-ng-green underline-offset-2 hover:underline">
                  Unlock all markets · {pricing.available === false ? "See current price" : formatMonthly(planFrom(pricing, "silver").price)}
                </Link>
              </div>
            )}
            <MarketGrid pred={pred} date={fixture?.date} leagueName={selectedMeta?.name || league} />
            </>
          )}
        </div>
      )}
      {/* Free-tier limit reached — paywall overlay */}
      {/* Allowance countdown. Reported by the endpoint that enforces it, so it
          can never claim a number the server would refuse. */}
      {quota && quota.limit != null && quota.limit > 0 && !signupPrompt && !limitInfo && (
        <p className="mt-4 text-ds-xs text-ds-muted text-center">
          {quota.repeated ? (
            <>Previously analysed today — this did not use another slot.</>
          ) : quota.limit - quota.used > 0 ? (
            <>
              <b className="text-ds-fg tabular-nums">{quota.limit - quota.used}</b> of{" "}
              {quota.limit} unique match analys{quota.limit === 1 ? "is" : "es"} left
              {quota.scope === "per_league" && ` in ${selectedMeta?.name || quota.league || league}`} today
              {quota.anon && " — no account needed"}
            </>
          ) : (
            <>{quota.scope === "per_league"
              ? `That was your last prediction in ${selectedMeta?.name || quota.league || league} today`
              : "That was your last free prediction today"}</>
          )}
        </p>
      )}

      {quota?.grandfatheredUntil && !signupPrompt && !limitInfo && (
        <p className="mt-4 text-ds-xs text-ds-muted text-center">
          Your existing paid access remains uncapped until {new Date(quota.grandfatheredUntil).toLocaleDateString()}.
        </p>
      )}
      <SlipTray />
    </div>
  );
}

// Bookmaker-style market panel. Each section shows selection · estimated chance % · fair odds.
function MarketGrid({ pred, date, leagueName }: { pred: Prediction; date?: string; leagueName?: string }) {
  const slip = useSlip();
  const matchKey = slipMatchKey({ date, league: pred.league, home: pred.home, away: pred.away });
  const slipContext = useMemo<MarketSlipContext>(() => ({
    inSlip: slip.find((leg) => leg.matchKey === matchKey) ?? null,
    add: (market, option) => addToSlip({
      matchKey,
      league: pred.league,
      leagueName,
      date,
      home: pred.home,
      away: pred.away,
      market,
      selection: option.name,
      probability: option.p,
      fairOdds: Math.round((1 / Math.max(0.001, option.p)) * 100) / 100,
    }),
  }), [date, leagueName, matchKey, pred.away, pred.home, pred.league, slip]);
  const m = pred.markets;
  if (pred.elo_only) {
    return (
      <div className="card p-4 text-body-sm text-ink-secondary leading-relaxed">
        <b className="text-ink-primary">Match result only for this one.</b>{" "}
        {pred.model_kind === "international_elo" ? (
          <>
            National-team fixtures use a separate national-team Elo model. It
            prices home, draw and away, but not scorelines or goals markets, so
            BTTS and Over/Under are left out rather than guessed.
          </>
        ) : (
          <>
            European ties are priced by comparing the two clubs&apos;
            league-adjusted strength, because the teams come from different
            leagues and there is no single model to train on the competition
            itself. That prices home/draw/away—but not goals markets—so BTTS
            and Over/Under are left out rather than guessed.
          </>
        )}
      </div>
    );
  }
  if (!m) return null;   // Free tier: markets stripped server-side, teaser shown by caller
  const H = pred.home, A = pred.away;

  // Titles written out in full: they are the slip's market names and the
  // terms the mobile app shares (tests/test_market_terminology.py).
  const goalLines: { line: string; title: string; over?: number; under?: number }[] = [
    { line: "0.5", title: "Total goals — Over/Under 0.5", over: m.over_0_5, under: m.over_0_5 === undefined ? undefined : 1 - m.over_0_5 },
    { line: "1.5", title: "Total goals — Over/Under 1.5", over: m.over_1_5, under: m.under_1_5 },
    { line: "2.5", title: "Total goals — Over/Under 2.5", over: m.over_2_5, under: m.under_2_5 },
    { line: "3.5", title: "Total goals — Over/Under 3.5", over: m.over_3_5, under: m.under_3_5 },
    { line: "4.5", title: "Total goals — Over/Under 4.5", over: m.over_4_5, under: m.over_4_5 === undefined ? undefined : 1 - m.over_4_5 },
    { line: "5.5", title: "Total goals — Over/Under 5.5", over: m.over_5_5, under: m.over_5_5 === undefined ? undefined : 1 - m.over_5_5 },
  ];

  // Main markets stay open; the rest fold into groups. Every market used to
  // render as its own expanded card, three-way options stacked full width on
  // a phone and six separate Over/Under cards, so a paid member scrolled
  // through about twenty screens of markets to reach the bottom.
  return (
    <MarketSlip.Provider value={slipContext}>
    <div className="space-y-3">
      <h2 className="text-lg font-semibold"><BarChart3 size={16} strokeWidth={2} aria-hidden="true" /> All markets · estimated chance &amp; fair odds</h2>
      <p className="text-ds-xs text-ds-subtle">
        Tap a selection to add it to your own slip. One leg per match: picking another market for this match swaps it.
      </p>
      <details className="group/guide rounded-ds-md border border-ds-border bg-ds-inset px-3 text-ds-xs leading-relaxed text-ds-subtle">
        <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 font-medium text-ds-muted">
          How to read these
          <ChevronDown size={14} className="shrink-0 transition-transform duration-ds group-open/guide:rotate-180" aria-hidden="true" />
        </summary>
        <p className="pb-3">
          Each percentage is BankerAI&apos;s estimated chance for that selection, not a guarantee; the
          number after @ is the fair odds (1 ÷ chance). Bookmaker guide: 1 = home, X = draw, 2 = away;
          GG/NG means both teams to score Yes/No. Use the code in brackets when searching Bet9ja,
          BetKing, SportyBet or 1xBet. Market names and availability can vary by match.
        </p>
      </details>

      <MarketSection title="Full-time result (1X2)"
        options={[
          { name: `${H} (1)`, p: pred.p_home },
          { name: "Draw (X)", p: pred.p_draw },
          { name: `${A} (2)`, p: pred.p_away },
        ]} highlight />

      <MarketSection title="Double chance (1X / 12 / X2)"
        options={[
          { name: `${H} or Draw (1X)`, p: pred.p_home + pred.p_draw },
          { name: `No draw — ${H} or ${A} (12)`, p: pred.p_home + pred.p_away },
          { name: `Draw or ${A} (X2)`, p: pred.p_draw + pred.p_away },
        ]} />

      <MarketSection title="Both teams to score (BTTS / GG–NG)"
        options={[
          { name: "Yes (GG)", p: m.btts_yes },
          { name: "No (NG)",  p: m.btts_no },
        ]} />

      {/* Six Over/Under lines in one card: a row per line, Over and Under
          side by side. Each row keeps its own market title, so a leg added
          here reads exactly as it did on the slip before. */}
      <section aria-label="Total goals — Over/Under" className="card p-3 border-ng-green/40">
        <div className="mb-2 text-xs uppercase tracking-wider text-ds-muted">Total goals — Over/Under</div>
        <div className="space-y-2">
          {goalLines.filter((g) => g.over !== undefined && g.under !== undefined).map((g) => (
            <MarketSection key={g.line} inline label={g.line}
              title={g.title}
              options={[
                { name: `Over ${g.line}`, short: "Over", p: g.over! },
                { name: `Under ${g.line}`, short: "Under", p: g.under! },
              ]} />
          ))}
        </div>
      </section>

      <MarketSection title="Half-time result (HT 1X2)"
        options={[
          { name: `${H} (1)`, p: m.ht_home },
          { name: "Draw (X)", p: m.ht_draw },
          { name: `${A} (2)`, p: m.ht_away },
        ]} />

      {/* Extra time only exists in a knockout tie. On a league match this
          offered "Yes → ET/pens" for a game that simply ends level. */}
      {pred.model_kind && pred.model_kind !== "domestic_model" && (
        <MarketSection title="Draw at 90'"
          options={[
            { name: "Yes → ET/pens", p: m.draw_at_90 },
            { name: "Decided",       p: 1 - m.draw_at_90 },
          ]} />
      )}

      {/* "1 & GG", "1X & Over 1.5": the bets slips are built from. The slip
          takes one leg per match, so a combination is the only way to carry
          a result and a goals condition from one match together, priced as
          one event rather than two legs multiplied as if independent. */}
      {m.home_and_gg !== undefined && (
        <MarketGroup title="Result & goals combos">
          {COMBO_RESULT_ROWS.map(({ key, title, label }) => (
            <MarketSection key={key} title={title}
              options={[
                { name: `${H} & ${label} (1 & ${label})`, p: m[`home_and_${key}`]! },
                { name: `Draw & ${label} (X & ${label})`, p: m[`draw_and_${key}`]! },
                { name: `${A} & ${label} (2 & ${label})`, p: m[`away_and_${key}`]! },
              ]} />
          ))}
          {COMBO_DC_ROWS.map(({ key, title, label }) => (
            <MarketSection key={key} title={title}
              options={[
                { name: `${H} or Draw & ${label} (1X & ${label})`, p: m[`dc_1x_and_${key}`]! },
                { name: `${H} or ${A} & ${label} (12 & ${label})`, p: m[`dc_12_and_${key}`]! },
                { name: `Draw or ${A} & ${label} (X2 & ${label})`, p: m[`dc_x2_and_${key}`]! },
              ]} />
          ))}
          {m.gg_and_over_2_5 !== undefined && m.gg_and_under_2_5 !== undefined && (
            <MarketSection title="GG & Over/Under 2.5"
              options={[
                { name: "GG & Over 2.5", p: m.gg_and_over_2_5 },
                { name: "GG & Under 2.5", p: m.gg_and_under_2_5 },
              ]} />
          )}
        </MarketGroup>
      )}

      {m.home_over_0_5 !== undefined && (
        <MarketGroup title="Team goals">
          {([["home", H], ["away", A]] as const).map(([side, team]) => (
            // p-2, not the Total goals card's p-3: this table already sits
            // inside a group's padding, and the extra 8px keeps Over and
            // Under on one line beside their figures on a 390px phone.
            <section key={side} aria-label={`${team} goals — Over/Under`} className="card p-2">
              <div className="mb-2 text-xs uppercase tracking-wider text-ds-muted">{team} goals — Over/Under</div>
              <div className="space-y-2">
                {TEAM_GOAL_LINES.map((line) => {
                  const over = m[`${side}_over_${line.replace(".", "_") as "0_5" | "1_5" | "2_5"}`];
                  return over === undefined ? null : (
                    <MarketSection key={line} inline label={line}
                      title={`${team} goals — Over/Under ${line}`}
                      options={[
                        { name: `${team} Over ${line}`, short: "Over", p: over },
                        { name: `${team} Under ${line}`, short: "Under", p: 1 - over },
                      ]} />
                  );
                })}
              </div>
            </section>
          ))}
        </MarketGroup>
      )}

      <MarketGroup title="Goals & timing">
        {m.btts_2plus !== undefined && (
          <MarketSection title="Both teams to score 2+ goals"
            options={[
              { name: "Yes", p: m.btts_2plus },
              { name: "No",  p: 1 - m.btts_2plus },
            ]} />
        )}
        {m.first_home !== undefined && (
          <MarketSection title="First team to score (1st goal)"
            options={[
              { name: H,      p: m.first_home! },
              { name: "None", p: m.first_none! },
              { name: A,      p: m.first_away! },
            ]} />
        )}
        {m.early_over_1_5 !== undefined && (
          <>
            <MarketSection title="Early goals (first ~20 min) · Over 1.5"
              options={ouRow(m.early_over_1_5)} />
            <MarketSection title="Early goals · Over 2.5"
              options={ouRow(m.early_over_2_5)} />
          </>
        )}
        <MarketSection title="Clean sheet"
          options={[
            { name: `${H} keep CS`, p: m.clean_sheet_home },
            { name: `${A} keep CS`, p: m.clean_sheet_away },
          ]} />
      </MarketGroup>

      <MarketGroup title="Margins & handicaps">
        <MarketSection title={`${H} winning margin`}
          options={[
            { name: "by 1",  p: m.home_margin_1 },
            { name: "by 2",  p: m.home_margin_2 },
            { name: "by 3+", p: m.home_margin_3plus },
          ]} />
        <MarketSection title={`${A} winning margin`}
          options={[
            { name: "by 1",  p: m.away_margin_1 },
            { name: "by 2",  p: m.away_margin_2 },
            { name: "by 3+", p: m.away_margin_3plus },
          ]} />
        {m.handicap_home_minus_1 && (
          <MarketSection title={`3-way handicap 0:1 — ${H} −1 (away starts 1–0)`}
            options={[
              { name: H, p: m.handicap_home_minus_1.home },
              { name: "Draw", p: m.handicap_home_minus_1.draw },
              { name: A, p: m.handicap_home_minus_1.away },
            ]} />
        )}
        {m.handicap_home_plus_1 && (
          <MarketSection title={`3-way handicap 1:0 — ${H} +1 (home starts 1–0)`}
            options={[
              { name: H, p: m.handicap_home_plus_1.home },
              { name: "Draw", p: m.handicap_home_plus_1.draw },
              { name: A, p: m.handicap_home_plus_1.away },
            ]} />
        )}
        {m.asian_home_minus_1_5 && (
          <MarketSection title={`Asian Handicap −1.5 (${H})`}
            options={[
              { name: `${H} −1.5`, p: m.asian_home_minus_1_5.home },
              { name: `${A} +1.5`, p: m.asian_home_minus_1_5.away },
            ]} />
        )}
        {m.asian_home_minus_0_5 && (
          <MarketSection title={`Asian Handicap −0.5 (${H})`}
            options={[
              { name: `${H} −0.5`, p: m.asian_home_minus_0_5.home },
              { name: `${A} +0.5`, p: m.asian_home_minus_0_5.away },
            ]} />
        )}
        {m.asian_home_plus_0_5 && (
          <MarketSection title={`Asian Handicap +0.5 (${H})`}
            options={[
              { name: `${H} +0.5`, p: m.asian_home_plus_0_5.home },
              { name: `${A} −0.5`, p: m.asian_home_plus_0_5.away },
            ]} />
        )}
      </MarketGroup>

      {m.home_lead_1 !== undefined && (
        <MarketGroup title="Leads at any time">
          <MarketSection title={`${H} to lead by 1+ at any time`}
            options={[
              { name: "Yes", p: m.home_lead_1! },
              { name: "No",  p: 1 - m.home_lead_1! },
            ]} />
          <MarketSection title={`${H} to lead by 2+ at any time`}
            options={[
              { name: "Yes", p: m.home_lead_2! },
              { name: "No",  p: 1 - m.home_lead_2! },
            ]} />
          <MarketSection title={`${A} to lead by 1+ at any time`}
            options={[
              { name: "Yes", p: m.away_lead_1! },
              { name: "No",  p: 1 - m.away_lead_1! },
            ]} />
          <MarketSection title={`Any team to lead by 2+ at any time`}
            options={[
              { name: "Yes", p: m.any_team_lead_2! },
              { name: "No",  p: 1 - m.any_team_lead_2! },
            ]} />
        </MarketGroup>
      )}
    </div>
    </MarketSlip.Provider>
  );
}

const COMBO_RESULT_ROWS = [
  { key: "gg", title: "Result & GG", label: "GG" },
  { key: "ng", title: "Result & NG", label: "NG" },
  { key: "over_1_5", title: "Result & Over 1.5", label: "Over 1.5" },
  { key: "over_2_5", title: "Result & Over 2.5", label: "Over 2.5" },
  { key: "under_2_5", title: "Result & Under 2.5", label: "Under 2.5" },
  { key: "under_3_5", title: "Result & Under 3.5", label: "Under 3.5" },
] as const;
const COMBO_DC_ROWS = [
  { key: "over_1_5", title: "Double chance & Over 1.5", label: "Over 1.5" },
  { key: "over_2_5", title: "Double chance & Over 2.5", label: "Over 2.5" },
  { key: "gg", title: "Double chance & GG", label: "GG" },
] as const;
const TEAM_GOAL_LINES = ["0.5", "1.5", "2.5"] as const;

/** A folded group of secondary markets. The count tells the reader what is
 *  inside before they open it. */
function MarketGroup({ title, children }: { title: string; children: React.ReactNode }) {
  const count = Children.toArray(children).filter(Boolean).length;
  if (count === 0) return null;
  return (
    <details className="group/mg rounded-ds-lg border border-ds-border bg-ds-raised">
      <summary className="flex min-h-12 cursor-pointer select-none items-center justify-between gap-3 px-4 text-ds-sm font-semibold text-ds-fg">
        <span>{title} <span className="font-normal text-ds-subtle">· {count} {count === 1 ? "market" : "markets"}</span></span>
        <ChevronDown size={16} className="shrink-0 transition-transform duration-ds group-open/mg:rotate-180" aria-hidden="true" />
      </summary>
      <div className="space-y-3 px-3 pb-3">{children}</div>
    </details>
  );
}

function ouRow(overP?: number): { name: string; p: number }[] {
  if (overP === undefined) return [];
  return [{ name: "Over", p: overP }, { name: "Under", p: 1 - overP }];
}

interface MarketOption {
  /** The selection as the slip records it. */
  name: string;
  p: number;
  /** Shorter on-screen text where the row already says the rest ("Over"
   *  beside the 2.5 line). Defaults to `name`. */
  short?: string;
}
interface MarketSlipContext {
  inSlip: SlipLeg | null;
  add: (market: string, option: MarketOption) => void;
}
/** Lets every market row add itself to the user's slip without threading
 *  props through forty MarketSection calls. Null outside MarketGrid. */
const MarketSlip = createContext<MarketSlipContext | null>(null);

function MarketSection({ title, options, highlight, inline, label }:
  { title: string; options: MarketOption[]; highlight?: boolean;
    /** A row inside a combined card (the Over/Under table): no card chrome,
     *  `label` on the left instead of the title. */
    inline?: boolean; label?: string }) {
  const slip = useContext(MarketSlip);
  if (options.length === 0) return null;
  const best = Math.max(...options.map((o) => o.p));
  const grid = (
    <div
      data-market-options={options.length}
      className={`grid gap-2 ${
        options.length === 2
          ? "grid-cols-2"
          : "grid-cols-1 sm:grid-cols-3"
      }`}
    >
      {options.map((o) => {
        const isBest = o.p === best;
        const inSlip = slip?.inSlip?.market === title && slip.inSlip.selection === o.name;
        // One line for the figures and a small +/✓ instead of an "Add" line,
        // so a row is ~48px rather than 64.
        const body = (
          <>
            {/* Short labels never wrap: in a two-up cell "Under" was split
                mid-word into "Und / er". Long ones still wrap by word. */}
            <span className={`min-w-0 text-sm leading-snug ${
              (o.short ?? o.name).length <= 12
                ? "whitespace-nowrap"
                // A full-width row (three options, stacked on a phone) has
                // room beside the figures, so a long label starts at zero
                // width and wraps there. In a two-up cell that squeezed the
                // label to a sliver and broke it mid-word, so it keeps its
                // natural width and the figures drop below when needed.
                : `${options.length === 2 ? "" : "flex-1 basis-0 "}[overflow-wrap:break-word] [text-wrap:pretty]`
            }`}>{o.short ?? o.name}</span>
            <span className="ml-auto flex shrink-0 items-center gap-2">
              <span className="text-right leading-tight">
                <span className={`block text-sm font-bold tabular-nums ${isBest ? "text-ds-accent" : ""}`}>
                  {Math.round(o.p * 100)}%
                </span>
                <span className="block text-ds-subtle text-[11px] tabular-nums">@ {(1 / Math.max(0.001, o.p)).toFixed(2)}</span>
              </span>
              {slip && (
                inSlip
                  ? <Check size={14} strokeWidth={3} aria-hidden="true" className="text-ds-accent" />
                  : <Plus size={14} strokeWidth={2.5} aria-hidden="true" className="text-ds-muted" />
              )}
            </span>
          </>
        );
        // flex-wrap: when the label and the figures cannot share a line (a
        // two-up cell on a 360px phone), the figures drop below the label
        // instead of the text running into the percentage.
        const rowClass = `min-h-12 ${inline ? "px-2" : "px-3"} py-2 rounded-md flex flex-wrap items-center justify-between gap-x-2 gap-y-1 ${
          inSlip
            ? "border-2 border-ds-accent bg-ds-accent/10"
            : isBest ? "bg-ng-green/15 border border-ng-green/40" : "bg-bg-dark border border-bg-border"
        }`;
        return slip ? (
          <button key={o.name} type="button"
            data-market-selection
            aria-pressed={inSlip}
            aria-label={`${inSlip ? "In your slip" : "Add to your slip"}: ${title}, ${o.name}, ${Math.round(o.p * 100)}%`}
            onClick={() => slip.add(title, o)}
            className={`${rowClass} w-full text-left transition-colors hover:border-ds-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent`}>
            {body}
          </button>
        ) : (
          <div key={o.name} data-market-selection className={rowClass}>{body}</div>
        );
      })}
    </div>
  );
  if (inline) {
    return (
      <div role="group" aria-label={title} className="grid grid-cols-[2.25rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-sm font-semibold tabular-nums text-ds-muted">{label}</span>
        {grid}
      </div>
    );
  }
  return (
    <section
      aria-label={title}
      className={`card p-3 ${highlight ? "border-ng-green/40" : ""}`}
    >
      <div className="text-ds-muted text-xs uppercase tracking-wider mb-2">{title}</div>
      {grid}
    </section>
  );
}


function InjuryList({ title, list }: { title: string; list: InjuryEntry[] }) {
  const outs   = list.filter((p) => p.severity >= 2).slice(0, 4);
  const doubts = list.filter((p) => p.severity === 1).slice(0, 3);
  if (outs.length === 0 && doubts.length === 0) {
    return (
      <div className="card p-4">
        <div className="font-semibold mb-2">{title}</div>
        <div className="text-ds-subtle text-sm">No unavailable players in the current feed.</div>
      </div>
    );
  }
  return (
    <div className="card p-4">
      <div className="font-semibold mb-2">{title}</div>
      {outs.map((p, i) => (
        <div key={i} className="text-sm mb-1">
          <span className="text-red-400 font-semibold">{p.status_label}</span>
          <span className="text-white ml-1">{p.name}</span>
          <span className="text-ds-subtle ml-1">({p.position})</span>
        </div>
      ))}
      {doubts.map((p, i) => (
        <div key={i} className="text-sm mb-1">
          <span className="text-ds-warn font-semibold">{p.status_label}</span>
          <span className="text-white ml-1">{p.name}</span>
          <span className="text-ds-subtle ml-1">({p.position})</span>
        </div>
      ))}
    </div>
  );
}

function ScorerList({ title, list }:
  { title: string; list: {name: string; prob: number; per90: number}[] }) {
  if (list.length === 0) {
    return (
      <div className="card p-4">
        <div className="font-semibold mb-2">{title}</div>
        <div className="text-ds-subtle text-sm">No player data available.</div>
      </div>
    );
  }
  return (
    <div className="card p-4">
      <div className="font-semibold mb-3">{title}</div>
      {/* A 0% row ("0.00 G/90 · 0%") says only that a player will not score. */}
      {list.filter((p) => Math.round(p.prob * 100) > 0).map((p) => (
        <div key={p.name} className="flex justify-between items-center mb-2 text-sm">
          <div>
            <span className="font-semibold">{p.name}</span>
            <span className="text-ds-subtle text-xs ml-2">
              {p.per90.toFixed(2)} G/90
            </span>
          </div>
          <div className="text-ds-accent font-bold">
            {Math.round(p.prob * 100)}%
          </div>
        </div>
      ))}
    </div>
  );
}

/** The shape of a result, held while the model runs, so the page does not
 *  jump from a button to a full prediction. */
function ResultSkeleton() {
  return (
    <div role="status" aria-label="Running the model" className="space-y-4">
      <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-5 space-y-3">
        <div className="h-3 w-32 rounded bg-ds-hover animate-pulse" />
        <div className="h-8 w-56 rounded bg-ds-hover animate-pulse" />
        <div className="h-3 w-full rounded-full bg-ds-hover animate-pulse" />
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-10 rounded bg-ds-hover animate-pulse" />)}
        </div>
      </div>
      <div className="h-24 rounded-ds-lg border border-ds-border bg-ds-raised animate-pulse" />
      <span className="sr-only">Running the model…</span>
    </div>
  );
}

function pct(v: number) { return `${Math.round(v * 100)}%`; }

function MetricCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card p-4 text-center">
      <div className="text-ds-subtle text-xs">{label}</div>
      <div className="text-3xl font-bold my-1">{value}</div>
      {sub && <div className="text-ds-accent text-xs">{sub}</div>}
    </div>
  );
}

function Bar({ label, v }: { label: string; v: number }) {
  return (
    <div className="card p-3">
      <div className="text-ds-subtle text-xs">{label}</div>
      <div className="font-semibold">{Math.round(v * 100)}%</div>
      <div className="mt-1 h-1 bg-bg-border rounded-full overflow-hidden">
        <div className="h-full bg-ng-green-light" style={{ width: `${v * 100}%` }} />
      </div>
    </div>
  );
}
