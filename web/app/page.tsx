"use client";

// `Home` is not imported: this file already exports a component named Home.
// Lucide's house glyph is aliased instead.
import { Activity, Banknote, BarChart3, Bitcoin, BookOpen, Brain, Check, CheckCircle2, ClipboardList,
         CreditCard, Goal, Hand, History, House as HouseIcon, Lock, MessageCircle,
         Rocket, Scale, Search, Settings, Star, Stethoscope, Target, Ticket,
         TrendingUp, Trophy, Undo2, Wallet, X, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Pick } from "@/lib/api";
import { AnimatedCount } from "@/components/AnimatedCount";
import { Reveal } from "@/components/Reveal";
import { MatchCard } from "@/components/MatchCard";
import { PickListSkeleton } from "@/components/Skeleton";
import { EmptyState } from "@/components/EmptyState";
import { NotificationFeed } from "@/components/NotificationFeed";
import {
  getReferredBy, setMyReferralCode, buildReferralLink, buildWhatsAppShare,
} from "@/lib/referrals";

const LAUNCH = new Date("2026-08-15T12:30:00Z").getTime();
const SIGNUP_FORMSPREE_URL = "https://formspree.io/f/xpqvanqa";

/**
 * Presentation copy for the pricing cards — CTA wording, a one-line position,
 * and a trimmed benefit list.
 *
 * Deliberately NOT in lib/tiers.ts. That file mirrors nigeria/paystack.py's
 * TIER_* and is the single source of truth for prices and limits, so it stays
 * untouched; the cards still read `price_display` and `picks_per_day` straight
 * from it and no amount is duplicated here.
 *
 * The cards previously rendered every `features` entry verbatim, which made
 * Diamond three lines taller than Free and buried the differences. Each plan
 * now shows at most four benefits, each phrased to answer "what do I get that
 * the tier below doesn't".
 */
const PLAN_UI: Record<string, { tagline: string; cta: string; highlights: string[] }> = {
  free: {
    tagline: "Try the model",
    cta: "Start Free",
    highlights: [
      "3 AI picks every day",
      "Plain-English reason for every pick",
      "Community WhatsApp channel",
      "Full track record access",
    ],
  },
  silver: {
    tagline: "For regular punters",
    cta: "Upgrade to Silver",
    highlights: [
      "10 picks daily",
      "All markets — BTTS, O/U, correct score",
      "WhatsApp VIP group",
      "Ad-free dashboard",
    ],
  },
  gold: {
    tagline: "Best value",
    cta: "Choose Gold",
    highlights: [
      "25 picks daily",
      "Accumulator builder + booking codes",
      "Odds-movement alerts",
      "Telegram VIP access",
    ],
  },
  diamond: {
    tagline: "Maximum edge",
    cta: "Go Diamond",
    highlights: [
      "Everything in Gold",
      "Top 5 daily performance report",
      "Dream Payout Builder (₦50k → ₦1M)",
      "Monthly 1-on-1 strategy call",
    ],
  },
};

import Link from "next/link";
import { TIERS as TIER_CATALOG } from "@/lib/tiers";
import { FIRST_PICK_LABEL, SUPPORTED_LEAGUES, TRAINING_MATCHES, TRAINING_SPAN } from "@/lib/trackRecord";
import { useSession } from "@/lib/useSession";
import { useTier } from "@/lib/useTier";

export default function Home() {
  // The landing page had no session awareness at all, so a signed-in customer
  // was still told to "Start free · No card required" on their own home page.
  // `loading` matters as much as `user`: asserting the logged-out CTA while the
  // session restores is what produces the wrong-state flash.
  const { user, loading: sessionLoading } = useSession();
  const signedIn = !sessionLoading && !!user;

  const [days, setDays] = useState<number | null>(null);
  const [picks, setPicks] = useState<Pick[] | null>(null);
  const [heroPick, setHeroPick] = useState<Pick | undefined>(undefined);
  const [signup, setSignup] = useState<{ code?: string; error?: string }>({});
  const [leagueCount, setLeagueCount] = useState<number>(SUPPORTED_LEAGUES);
  // Whether the last-matchday fetch actually failed. Without this an empty
  // list is rendered as "no graded picks", which is a claim about the record
  // rather than about the request — and the record is the one thing this
  // section exists to be honest about.
  const [historyFailed, setHistoryFailed] = useState(false);
  // Entitlement comes from /me with retry, not from the /picks envelope. The
  // envelope degrades to "waitlist" whenever the API is cold, which is exactly
  // when a paying member would be shown the free tier's allowance.
  const tierState = useTier(signedIn ? user?.email : undefined);

  useEffect(() => {
    const tick = () => setDays(Math.max(0, Math.floor((LAUNCH - Date.now()) / 86_400_000)));
    tick();
    const id = setInterval(tick, 3600_000);
    return () => clearInterval(id);
  }, []);

  // Two different jobs, two different sources — they were sharing one
  // backtest call, which is why the hero card advertised a re-scored
  // historical fixture as "Today's pick" and "Last matchday" reported the
  // model's performance from a simulation.
  useEffect(() => {
    // Wait for the session, then identify the caller — /picks is tier-gated on
    // the email query param, so an anonymous request is answered as "waitlist"
    // and capped at 3 regardless of what the caller actually pays for. This
    // page asked anonymously, so a Diamond member's hero card was picked from
    // the free slate instead of their own 25. Same fix already applied on
    // /picks; the two must stay in step.
    if (sessionLoading) return;
    // Hero card: a real upcoming pick, because it is labelled "Today's pick".
    api.picks({ mode: "upcoming", n: 5, email: user?.email || undefined })
      .then((r) => setHeroPick(r.picks[0]))
      .catch(() => setHeroPick(undefined));
    // "Last matchday": settled picks only, same rule as everywhere else.
    api.picksHistory({ n: 10 })
      .then((r) => {
        setHistoryFailed(!!r.unavailable);
        setPicks(r.picks.filter((x) => x.correct !== null));
      })
      .catch(() => { setHistoryFailed(true); setPicks([]); });
  }, [sessionLoading, user?.email]);

  // League count comes from the same endpoint the rest of the site uses, so
  // adding a league updates the headline without anyone editing copy. Keeps
  // the constant on failure rather than blanking the stat.
  useEffect(() => {
    api.leagues().then((ls) => { if (ls.length) setLeagueCount(ls.length); }).catch(() => {});
  }, []);

  const correctCount = (picks ?? []).filter((p) => p.correct).length;

  async function submit(form: FormData) {
    setSignup({});
    const referredBy = getReferredBy();
    const payload = {
      name: String(form.get("name") || "").trim(),
      email: String(form.get("email") || "").trim().toLowerCase(),
      whatsapp: String(form.get("whatsapp") || "").trim(),
      state: String(form.get("state") || "").trim(),
      favourite_team: String(form.get("team") || "").trim(),
      tier_interest: String(form.get("tier") || "").trim(),
      referral_source: String(form.get("source") || "").trim(),
      invite_code: String(form.get("invite") || "").trim() || null,
      referred_by: referredBy || null,
    };

    try {
      const res = await api.signup(payload);
      // Remember the user's own referral code so the settings + referrals
      // views know what to display without another round-trip.
      if (res?.referral_code) setMyReferralCode(res.referral_code);

      // Fire signup to Formspree in parallel so it lands in your inbox even
      // when the FastAPI backend isn't reachable. Don't block or fail the
      // signup UX on this — tester still gets their referral code instantly.
      fetch(SIGNUP_FORMSPREE_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          _subject: `NEW SIGNUP · ${payload.name || "(no name)"} · ${payload.tier_interest || "no tier"}${
            referredBy ? ` · via ${referredBy}` : ""
          }`,
          ...payload,
          referral_code: res.referral_code,
          submitted_at: new Date().toISOString(),
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
        }),
      }).catch(() => { /* silent — signup already succeeded locally */ });

      setSignup({ code: res.referral_code });
    } catch (e) {
      setSignup({ error: e instanceof Error ? e.message : "Signup failed." });
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-4">
      {/* Hero — value-led headline, dual CTA, product mockup on right */}
      <section className="grid md:grid-cols-[1.4fr_1fr] gap-10 py-14 md:py-20">
        {/* hero-glow sits on this column, not the section, so the ambient light
            stays behind the headline and never reaches the pick card. */}
        <div className="hero-glow">
          {/* Entrance is applied to the supporting elements only — never to the
              h1 below. The headline is this page's LCP element, and starting
              it at opacity 0 delays Largest Contentful Paint by exactly the
              animation duration on the one screen where load speed converts.
              The pill and the CTAs arriving around a headline that is already
              there reads as composed; the reverse reads as slow. */}
          <div className="motion-rise flex items-center gap-2 text-ds-xs font-medium text-ds-subtle">
            <span className="w-1.5 h-1.5 rounded-ds-full bg-ds-accent" aria-hidden="true" />
            {signedIn ? `Live · ${leagueCount} leagues · updated every matchday` : "Live · free tier open · no card required"}
          </div>
          {/* Two weights, one colour. The second line was a green gradient
              fill — the clearest "AI landing page" tell on the whole screen,
              and it made the sentence harder to read, not easier. */}
          {/* Serif headline — the one idea taken from the DreamMotion reference.
              Weight 400 with tight negative tracking and a 1.0 line-height is
              what reads as editorial; the two-tone second line was already
              here and the reference independently does the same thing.
              Scoped to this headline: every token, radius and shadow is
              unchanged, and Space Grotesk stays the display face elsewhere. */}
          <h1 className="mt-4 font-serif text-[46px] md:text-[64px] font-normal leading-[1.02] tracking-[-0.02em] text-ds-fg">
            Smarter football predictions.
            <br />
            <span className="text-ds-muted">Backed by data, not guesswork.</span>
          </h1>
          <p className="mt-5 text-ink-secondary text-body-lg leading-relaxed max-w-xl">
            AI picks across {leagueCount} leagues, priced against real bookmaker odds
            and explained in plain English. Every prediction is hash-committed
            <b className="text-ink-primary"> before</b> kickoff — nothing gets
            cherry-picked after the fact.
          </p>

          {/* Trust bullets — biggest competitive advantage, above the fold.
              Tightened to 3 punchy ones; the 'no deleted history' one was
              a restatement of 'public track record'. */}
          <ul className="mt-6 grid gap-2 max-w-md">
            <TrustCheck>Every prediction hash-committed <b>before</b> kickoff</TrustCheck>
            <TrustCheck>Full public track record — wins <em>and</em> losses shown</TrustCheck>
            <TrustCheck>Real bookmaker odds — value in plain English</TrustCheck>
          </ul>

          {/* One band, not four tiles in four colours.
              Prediction accuracy sat first and rendered "—" whenever no picks
              had settled, so the most prominent number on the page was
              routinely blank. Volume figures are stable and honest, so they
              lead; accuracy lives on /track-record where it carries its
              sample size. */}
          {/* Every figure here is read from its source, not typed in. The
              hardcoded set drifted: "142k" understated a training set that had
              grown to 143,411, and "free picks a day · 3" was shown to signed-in
              subscribers who are entitled to more — a paying member was being
              quoted the free tier's allowance on their own home page. */}
          <dl className="mt-8 max-w-xl grid grid-cols-3 divide-x divide-ds-border border-y border-ds-border">
            {[
              { v: String(leagueCount), l: "leagues covered" },
              { v: `${Math.round(TRAINING_MATCHES / 1000)}k`, l: "matches analysed" },
              // Signed out, "free picks a day · 3" is a true statement about the
              // free plan. Signed in it is a statement about *you*, so it must
              // never be answered from a default: a member on Gold or Diamond
              // reading "3" on their own home page is the thing being fixed.
              // While the lookup is in flight or has failed we show "—" rather
              // than the cheapest number — unknown is honest, wrong is not.
              signedIn
                ? { v: tierState.limit != null ? String(tierState.limit) : "—",
                    l: "your picks a day" }
                : { v: "3", l: "free picks a day" },
            ].map((s_) => (
              <div key={s_.l} className="px-4 py-4 first:pl-0">
                <dt className="text-ds-xs text-ds-subtle">{s_.l}</dt>
                <dd className="mt-0.5 font-display text-ds-xl font-bold tabular-nums text-ds-fg">
                  {s_.v}
                </dd>
              </div>
            ))}
          </dl>

          {/* Dual CTA */}
          <div className="motion-rise mt-8 flex flex-wrap items-center gap-3"
               style={{ animationDelay: "calc(var(--motion-stagger) * 2)" }}>
            <Link
              href="/picks"
              className="inline-flex items-center gap-2 bg-ds-accent text-ds-accent-fg px-5 min-h-[48px] rounded-ds-md text-ds-sm font-semibold shadow-ds-glow hover:brightness-[1.08] active:brightness-95 transition-[filter] duration-ds"
            >
              <Target size={16} strokeWidth={2} aria-hidden="true" /> See today's picks
              <span aria-hidden="true">→</span>
            </Link>
            {/* Secondary CTA depends on who's reading. While the session is
                still restoring we render a same-size placeholder rather than
                guess — guessing is what showed a paying customer a signup
                prompt, and it also keeps the row from reflowing. */}
            {sessionLoading ? (
              <div
                className="h-[48px] w-[188px] rounded-ds-md border border-ds-border bg-ds-hover/50 animate-pulse"
                aria-hidden="true"
              />
            ) : signedIn ? (
              <Link
                href="/accumulator"
                className="inline-flex flex-col items-start justify-center gap-0 border border-ds-border-strong px-5 min-h-[48px] rounded-ds-md hover:border-ds-accent hover:bg-ds-hover transition-colors duration-ds"
              >
                <span className="text-ds-sm font-semibold text-ds-fg">Build an accumulator</span>
                <span className="text-ds-xs text-ds-subtle leading-tight">
                  Safe, balanced or go big
                </span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex flex-col items-start justify-center gap-0 border border-ds-border-strong px-5 min-h-[48px] rounded-ds-md hover:border-ds-accent hover:bg-ds-hover transition-colors duration-ds"
              >
                <span className="text-ds-sm font-semibold text-ds-fg">Start free</span>
                <span className="text-ds-xs text-ds-subtle leading-tight">No card required</span>
              </Link>
            )}
          </div>

          {/* Social proof.
              Five gold stars used to sit here. There is no rating behind them —
              no review platform, no score — so they implied a 5-star average we
              have never collected. Removed rather than restyled; the same
              judgement as every other unearned claim on this site. (They were
              also stacking vertically, because lucide SVGs render display:block.) */}
          {/* Both claims that stood here were false. "100K+ predictions
              analysed since 2024" counted training matches as predictions and
              backdated them two years — the first pick was published on
              FIRST_PICK_DATE. "Growing community of Naija football fans"
              described a user base that does not exist yet. Replaced with the
              two facts that are actually checkable: the size of the training
              set (recount: scripts/count_training_matches.py) and the date the
              live record opens, linked to the page that proves it. */}
          <div className="motion-rise mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-ds-xs text-ds-subtle"
               style={{ animationDelay: "calc(var(--motion-stagger) * 3)" }}>
            <span>
              Trained on {TRAINING_MATCHES.toLocaleString()} matches, {TRAINING_SPAN}
            </span>
            <span className="opacity-40" aria-hidden="true">·</span>
            <span>
              Publishing picks since {FIRST_PICK_LABEL} —{" "}
              <Link href="/track-record" className="underline underline-offset-2 hover:text-ds-fg">
                every result on the record
              </Link>
            </span>
          </div>
        </div>

        {/* Right column — product mockup card showing a live "Today's AI Pick" */}
        <Reveal className="self-start" delay={120}>
          <HeroPickMockup pick={heroPick} />
        </Reveal>
      </section>

      {/* Countdown + Accumulator — split into a 2-card strip so each concept
          reads cleanly instead of being crammed into one text-heavy widget. */}
      <Reveal>
        <section className="grid gap-3 sm:grid-cols-2 pb-4">
          <div className="rounded-2xl border border-outline-subtle bg-gradient-to-br from-ng-green/10 via-surface-raised to-surface-hover p-5 flex items-center gap-4">
            <div className="shrink-0 w-12 h-12 rounded-ds-md border border-ds-border bg-ds-inset grid place-items-center text-ds-fg">
              ⏰
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-caption text-ds-accent font-bold tracking-widest uppercase">
                EPL 2026/27 kickoff
              </div>
              <div className="font-display font-extrabold text-3xl text-ink-primary tabular-nums leading-none mt-1">
                {days != null ? <AnimatedCount value={days} /> : "…"}
                <span className="text-body-sm text-ink-tertiary font-normal ml-2">days</span>
              </div>
              <div className="text-caption text-ink-tertiary mt-1">
                Fixtures loaded · feed ready
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-gold/25 bg-gradient-to-br from-gold/10 via-surface-raised to-surface-hover p-5 flex items-center gap-4">
            <div className="shrink-0 w-12 h-12 rounded-ds-md border border-ds-border bg-ds-inset grid place-items-center text-ds-fg"><Ticket size={16} strokeWidth={2} aria-hidden="true" /></div>
            <div className="flex-1 min-w-0">
              <div className="text-caption text-ds-warn font-bold tracking-widest uppercase">
                Built for Naija
              </div>
              <div className="font-display font-bold text-lg text-ink-primary mt-1">
                Accumulator builder
              </div>
              <div className="text-caption text-ink-tertiary mt-0.5">
                Weekend slip, target odds, WhatsApp-ready
              </div>
              <Link
                href="/accumulator"
                className="inline-flex mt-2 items-center gap-1 text-caption bg-gold/15 hover:bg-gold/25 border border-gold/40 text-ds-warn px-2.5 py-1 rounded-lg font-bold transition-colors"
              >
                Try it →
              </Link>
            </div>
          </div>
        </section>
      </Reveal>

      {/* Leagues covered — grouped by region so scale signal reads at a glance
          instead of a wall of names. */}
      <Reveal>
        <section className="py-14 md:py-20 border-t border-outline-subtle">
          <SectionAnchor label="Coverage" />
          <h2 className="font-display text-ds-xl font-bold text-ds-fg mt-2">
            {leagueCount} leagues, 4 continents
          </h2>
          <p className="text-body-sm text-ink-secondary mt-2 max-w-xl">
            Every fixture from the top-flight cathedrals to the underdog basements. Every match graded and hash-committed.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                title: "Europe · Top",
                count: 10,
                leagues: ["🏴󠁧󠁢󠁥󠁮󠁧󠁿 Premier League", "🇪🇸 La Liga", "🇮🇹 Serie A", "🇩🇪 Bundesliga", "🇫🇷 Ligue 1", "🇳🇱 Eredivisie", "🇵🇹 Primeira", "🏴󠁧󠁢󠁳󠁣󠁴󠁿 Scottish Prem", "🇧🇪 Belgian Pro", "🇹🇷 Süper Lig"],
              },
              {
                title: "Europe · Lower",
                count: 10,
                leagues: ["🏴󠁧󠁢󠁥󠁮󠁧󠁿 Championship", "🏴󠁧󠁢󠁥󠁮󠁧󠁿 League One", "🏴󠁧󠁢󠁥󠁮󠁧󠁿 League Two", "🇩🇪 2. Bundesliga", "🇪🇸 Segunda", "🇮🇹 Serie B", "🇫🇷 Ligue 2", "🏴󠁧󠁢󠁳󠁣󠁴󠁿 Scottish Champ.", "🇵🇱 Ekstraklasa", "🇦🇹 Austrian Bundesliga"],
              },
              {
                title: "Americas · Asia · Nordics",
                count: 7,
                leagues: ["🇺🇸 MLS", "🇧🇷 Brasileirão", "🇲🇽 Liga MX", "🇦🇷 Primera División", "🇯🇵 J1 League", "🇸🇪 Allsvenskan", "🇳🇴 Eliteserien"],
              },
              {
                title: "UEFA + Others",
                count: 7,
                leagues: ["UCL qualifiers", "UEL qualifiers", "UECL qualifiers", "🇨🇭 Swiss Super", "🇩🇰 Danish Superliga", "🇷🇴 SuperLiga", "🇷🇺 Russian Prem"],
              },
            ].map((group) => (
              <div
                key={group.title}
                className="rounded-ds-lg border border-ds-border bg-ds-raised p-4"
              >
                <div className="flex items-baseline justify-between mb-2.5">
                  <span className="text-caption text-ds-accent uppercase tracking-widest font-bold">
                    {group.title}
                  </span>
                  <span className="font-display text-body font-extrabold text-ink-primary tabular-nums">
                    {group.count}
                  </span>
                </div>
                <ul className="space-y-1 text-body-sm text-ink-secondary">
                  {group.leagues.slice(0, 6).map((l) => (
                    <li key={l} className="truncate leading-relaxed">{l}</li>
                  ))}
                  {group.leagues.length > 6 && (
                    <li className="text-caption text-ink-tertiary">
                      + {group.leagues.length - 6} more
                    </li>
                  )}
                </ul>
              </div>
            ))}
          </div>
          <div className="text-caption text-ink-tertiary text-center mt-4">
            <Link href="/settings" className="text-ds-accent hover:underline font-semibold">See every league →</Link>
          </div>
        </section>
      </Reveal>

      {/* How it works — 3 step visual flow with concrete data points */}
      <Reveal>
        <section className="py-14 md:py-20 border-t border-outline-subtle">
          <SectionAnchor label="How it works" />
          <h2 className="font-display text-ds-xl font-bold text-ds-fg mt-2">
            From data to your feed in three steps
          </h2>
          <p className="text-body-sm text-ink-secondary mt-2 max-w-xl">
            No mystery — every stage is measurable. Numbers are live.
          </p>
          <div className="mt-8 grid gap-4 md:grid-cols-3 md:gap-6">
            {[
              {
                step: "01", icon: Brain, title: "AI analyses",
                metric: `${TRAINING_MATCHES.toLocaleString()} matches`, metricHint: `across ${SUPPORTED_LEAGUES} leagues`,
                body: "Every fixture scored against team form, expected goals, injuries, H2H history, home/away splits, market movement — 100+ signals per match.",
              },
              {
                step: "02", icon: Target, title: "Finds value",
                metric: "vs de-vigged odds", metricHint: "not raw bookmaker prices",
                body: "The model prices every selection against real bookmaker odds after removing the vig. Only picks where the AI sees genuine edge make the cut.",
              },
              {
                step: "03", icon: Trophy, title: "Shows only the best",
                metricDynamic: true,
                body: "You get the top picks with a confidence score and a plain-English reason for each — never a black box, never a maybe.",
              },
            ].map((s, i) => (
              <div key={s.step} className="relative rounded-ds-lg border border-ds-border bg-ds-raised p-5">
                <div className="absolute -top-3 -left-3 w-9 h-9 rounded-ds-md bg-ds-accent grid place-items-center text-ds-accent-fg font-display font-bold text-ds-xs">
                  {s.step}
                </div>
                <div className="mb-3 mt-2 text-ink-tertiary"><s.icon size={26} strokeWidth={2} aria-hidden="true" /></div>
                <div className="font-display font-bold text-lg text-ink-primary">{s.title}</div>
                {s.metricDynamic ? (
                  <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-ng-green/10 border border-ng-green/30 text-ds-accent text-caption font-bold tabular-nums">
                    {picks && picks.length > 0
                      ? `${Math.round((correctCount / picks.length) * 100)}% accuracy · last matchday`
                      : "Live accuracy · updated after each matchday"}
                  </div>
                ) : (
                  <div className="mt-1.5">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-ng-green/10 border border-ng-green/30 text-ds-accent text-caption font-bold">
                      {s.metric}
                    </span>
                    <span className="text-caption text-ink-tertiary ml-1.5">{s.metricHint}</span>
                  </div>
                )}
                <div className="text-body-sm text-ink-secondary leading-relaxed mt-3">{s.body}</div>
                {i < 2 && (
                  <>
                    <div className="hidden md:flex absolute top-1/2 -right-4 -translate-y-1/2 w-8 h-8 rounded-full bg-surface-raised border border-ng-green/30 items-center justify-center text-ds-accent shadow-md z-10" aria-hidden="true">
                      →
                    </div>
                    <div className="md:hidden flex justify-center py-2 text-ds-accent" aria-hidden="true">↓</div>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      {/* How BankerAI works — 2-col: What the model sees | How it decides.
          Answers 'is this just random?' with a visible hash-commit badge. */}
      <Reveal>
        <section className="py-14 md:py-20 border-t border-outline-subtle">
          <SectionAnchor label="Under the hood" tone="info" />
          <h2 className="font-display text-ds-xl font-bold text-ds-fg mt-2">
            What our AI actually reads
          </h2>
          <p className="text-body-sm text-ink-secondary mt-2 max-w-2xl leading-relaxed">
            Every prediction is grounded in the same signals a professional trader uses.
            When they line up, we surface a pick. When they don't, we stay quiet — no picks
            made up to fill a weekly slot.
          </p>

          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <FeatureGroup
              tone="green"
              header="What the model sees"
              features={[
                { icon: Activity, label: "Team form", hint: "5-match rolling window" },
                { icon: Goal, label: "Expected Goals (xG)", hint: "attack + defence proxies" },
                { icon: Stethoscope, label: "Injuries + suspensions", hint: "starter-weighted" },
                { icon: History, label: "Head-to-head history", hint: "last 10 encounters" },
              ]}
            />
            <FeatureGroup
              tone="info"
              header="How it decides"
              features={[
                { icon: HouseIcon, label: "Home & away splits", hint: "per-team, per-season" },
                { icon: TrendingUp, label: "Bookmaker movement", hint: "opening → closing line" },
                { icon: Scale, label: "De-vigged fair odds", hint: "value gap in %" },
                { icon: Lock, label: "SHA-256 hash-commit", hint: "verifiable before kickoff" },
              ]}
            />
          </div>

          <div className="mt-6 text-center text-caption text-ink-tertiary">
            + 12 more signals in the ensemble ·
            <Link href="/about" className="text-info underline underline-offset-2 ml-1 font-semibold">Read the methodology →</Link>
          </div>
        </section>
      </Reveal>

      {/* Comparison — Others vs BankerAI. Desktop table, mobile row cards
          so nothing squeezes. Winning column gets a green 'BANKERAI' seal
          at the top so the choice reads as pre-committed. */}
      <Reveal>
        <section className="py-14 md:py-20 border-t border-outline-subtle">
          <SectionAnchor label="Why BankerAI" tone="gold" />
          <h2 className="font-display text-ds-xl font-bold text-ds-fg mt-2">
            What sets us apart
          </h2>
          <p className="text-body-sm text-ink-secondary mt-2 max-w-xl">
            Every column below is either verifiable on <Link href="/track-record" className="text-ds-accent underline underline-offset-2">/track-record</Link> or falsifiable in a court of law.
          </p>

          {(() => {
            const rows = [
              { label: "Track record",         them: "Hidden or edited",       us: "Every result public" },
              { label: "Pick source",          them: "Random tips",             us: "AI-driven analysis" },
              { label: "History",              them: "None shown",              us: "Public + hash-verified" },
              { label: "Explanations",         them: "None or 'trust me'",      us: "Plain English every time" },
              { label: "Bookmaker odds check", them: "Never",                   us: "Every pick priced" },
              { label: "Losses shown",         them: "Rarely",                  us: "Publicly counted" },
            ];
            return (
              <>
                {/* Desktop table */}
                {/* The seal and the rounded corners want opposite things from
                    the same element. overflow-hidden is what clips the green
                    column to the card's radius, but it also sliced the badge in
                    half; removing it freed the badge and left the green column
                    with a square corner poking out of the rounded card.
                    So: an unclipped wrapper holds the badge, and the card
                    inside keeps its clip. The badge mirrors the grid rather
                    than using a percentage offset, so it stays centred over the
                    winning column whatever the columns do. */}
                <div className="hidden md:block relative mt-11">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-3 inset-x-0 z-10 grid grid-cols-[1.4fr_1fr_1fr]"
                  >
                    <span /><span />
                    <span className="justify-self-center inline-flex items-center gap-1 whitespace-nowrap bg-ds-accent text-ds-accent-fg text-[10px] font-bold tracking-wide px-2.5 py-1 rounded-ds-full shadow-ds-glow">
                      <Check size={12} strokeWidth={2.5} aria-hidden="true" /> BANKERAI
                    </span>
                  </div>
                  <div className="rounded-ds-lg border border-ds-border bg-ds-raised overflow-hidden">
                  <div className="grid grid-cols-[1.4fr_1fr_1fr] text-caption uppercase tracking-widest font-bold border-b border-outline-subtle">
                    <div className="p-4 text-ink-tertiary"></div>
                    <div className="p-4 text-center text-ink-tertiary">Typical tipsters</div>
                    <div className="p-4 text-center bg-ng-green/15 text-ds-accent border-l border-ng-green/30">
                      <span className="sr-only">BankerAI</span>
                    </div>
                  </div>
                  {rows.map((row, i) => (
                    <div
                      key={row.label}
                      className={`grid grid-cols-[1.4fr_1fr_1fr] items-center text-body-sm ${
                        i < rows.length - 1 ? "border-b border-outline-subtle/60" : ""
                      }`}
                    >
                      <div className="p-4 text-ink-primary font-semibold">{row.label}</div>
                      <div className="p-4 text-center text-ink-tertiary">
                        <span className="mr-1.5 text-danger/70" aria-hidden="true"><X size={16} strokeWidth={2} aria-hidden="true" /></span>{row.them}
                      </div>
                      <div className="p-4 text-center bg-ng-green/5 text-ds-accent font-semibold border-l border-ng-green/20">
                        <span className="mr-1.5" aria-hidden="true"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>{row.us}
                      </div>
                    </div>
                  ))}
                  </div>
                </div>

                {/* Mobile — each row becomes its own card so nothing squeezes. */}
                <div className="md:hidden mt-8 space-y-3">
                  {rows.map((row) => (
                    <div key={row.label} className="rounded-ds-lg border border-ds-border bg-ds-raised overflow-hidden">
                      <div className="px-4 py-2.5 text-caption text-ink-primary font-bold uppercase tracking-widest border-b border-outline-subtle/60">
                        {row.label}
                      </div>
                      <div className="grid grid-cols-2 divide-x divide-outline-subtle/60">
                        <div className="p-3 text-body-sm text-ink-tertiary">
                          <div className="text-[10px] uppercase tracking-widest text-ink-tertiary font-semibold mb-1">Tipsters</div>
                          <div className="flex items-start gap-1.5">
                            <span className="text-danger/70 mt-0.5" aria-hidden="true"><X size={16} strokeWidth={2} aria-hidden="true" /></span>
                            <span>{row.them}</span>
                          </div>
                        </div>
                        <div className="p-3 bg-ng-green/5">
                          <div className="text-[10px] uppercase tracking-widest text-ds-accent font-semibold mb-1">BankerAI</div>
                          <div className="flex items-start gap-1.5 text-body-sm text-ds-accent font-semibold">
                            <span className="mt-0.5" aria-hidden="true"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
                            <span>{row.us}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            );
          })()}
        </section>
      </Reveal>

      {/* Backtest */}
      <Reveal>
        <section className="py-12 border-t border-outline-subtle">
          <div className="flex flex-wrap items-baseline justify-between mb-2 gap-3">
            <h2 className="font-display text-ds-xl font-bold text-ds-fg"><BarChart3 size={16} strokeWidth={2} aria-hidden="true" /> Last matchday — how the model actually did</h2>
            <a href="/track-record" className="text-ds-accent hover:underline text-body-sm font-semibold">
              <Search size={16} strokeWidth={2} aria-hidden="true" /> See full track record →
            </a>
          </div>
          <p className="text-ink-secondary text-body-sm mb-5">
            Model was blind to these matches during training. Every future pick is hash-committed{" "}
            <b>before</b> kickoff, so nothing gets cherry-picked.
          </p>

          {picks == null ? (
            <PickListSkeleton count={5} />
          ) : picks.length === 0 ? (
            /* Two different states that look identical if you conflate them:
               a record with nothing graded yet, and a request that failed.
               Only the first is a statement about the model. */
            historyFailed ? (
              <EmptyState
                kind="picks"
                title="Couldn't load the last matchday"
                subtitle="The results couldn't be fetched just now — this isn't an empty record. The model may be waking up; it usually clears in under a minute."
              />
            ) : (
              <EmptyState
                kind="picks"
                title="No picks to show"
                subtitle="No graded picks to show right now — check back after the next matchday."
              />
            )
          ) : (
            /* Results land one at a time, newest first — the model reporting
               back after the whistle. The summary pill arrives first, the way
               a grouped notification heads the stack. */
            <NotificationFeed className="space-y-3">
              <span className="inline-flex items-center gap-2 bg-gold/10 text-ds-warn border border-gold/40 px-3 py-1.5 rounded-full text-caption font-bold tracking-wide">
                <Target size={16} strokeWidth={2} aria-hidden="true" /> <AnimatedCount value={correctCount} />/{picks.length} CORRECT
              </span>
              {picks.map((p, i) => (
                <MatchCard
                  key={i}
                  home={p.home}
                  away={p.away}
                  league={p.league_name}
                  flag={p.flag}
                  pickLabel={p.selection || `${p.pick_team} to win`}
                  pickProb={p.pick_prob}
                  bookOdds={p.book_odds}
                  score={p.actual_score}
                  correct={p.correct}
                />
              ))}
            </NotificationFeed>
          )}
        </section>
      </Reveal>

      {/* How it works */}
      <Reveal>
        <section className="py-14 border-t border-outline-subtle">
          <h2 className="font-display text-ds-xl font-bold text-ds-fg mb-5">How it works</h2>
          <div className="grid md:grid-cols-3 gap-4">
            {[
              { t: "Data goes in", d: `${TRAINING_MATCHES.toLocaleString()} matches across ${SUPPORTED_LEAGUES} leagues (top flights + European second and third tiers). Elo, attack/defence, form, streaks, xG proxy, and market odds — updated every matchday.` },
              { t: "AI ranks picks", d: "XGBoost + LightGBM ensemble scores every fixture on confidence AND edge vs bookmakers. Only the top 10 make the weekly drop." },
              { t: "You get the code", d: "Picks land on WhatsApp/Telegram Friday evening — confidence, expected score, and a plain-English reason for each. Code ready." },
            ].map((c, i) => (
              <div key={c.t} className="card card-interactive p-6">
                <div className="text-3xl mb-3">{["1⃣", "2⃣", "3⃣"][i]}</div>
                <div className="font-display text-h2 font-semibold">{c.t}</div>
                <div className="text-ink-secondary text-body-sm mt-2 leading-relaxed">{c.d}</div>
              </div>
            ))}
          </div>

          {/* The handbook is the long-form version of these three cards, so this
              is where curiosity peaks — before signup, not after. */}
          <a
            href="/handbook"
                        className="group mt-4 flex items-center gap-4 p-4 rounded-2xl border border-gold/40 bg-gold/10 hover:bg-gold/20 active:scale-[0.99] transition-all min-h-[48px]"
          >
            <span className="shrink-0 w-11 h-11 rounded-xl bg-gold/20 border border-gold/40 grid place-items-center text-2xl" aria-hidden="true"><BookOpen size={16} strokeWidth={2} aria-hidden="true" /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-display font-bold text-ink-primary">
                Want the full picture? Read the handbook
              </span>
              <span className="block text-body-sm text-ink-secondary">
                All 13 steps — how we model teams, price every market, and find value against
                the bookmaker.
              </span>
            </span>
            <span className="shrink-0 text-ds-warn font-semibold group-hover:translate-x-0.5 transition-transform" aria-hidden="true">→</span>
          </a>
        </section>
      </Reveal>

      {/* Tiers */}
      <Reveal>
        <section className="py-14 border-t border-outline-subtle">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="font-display text-ds-xl font-bold text-ds-fg">Pricing built for Naira wallets</h2>
            <p className="text-ink-secondary text-body-sm mt-2">
              Free forever tier. Paid plans unlock more markets and live channels.
            </p>
          </div>

          {/* Trust strip. The full licence disclosure used to sit here as a
              four-line paragraph and dominated the section — it now reads as a
              reassurance line instead of a legal wall, with the detail one tap
              away on /about. Still states the not-a-bookmaker position, which
              is what keeps .ng registrar monitors comfortable. */}
          <div className="mt-6 mb-9 flex flex-col items-center gap-3">
            <p className="text-center text-body-sm text-ink-secondary max-w-xl leading-relaxed">
              BankerAI provides AI-generated football insights,{" "}
              <b className="text-ink-primary">not betting services</b>.{" "}
              <a
                href="/about"
                className="whitespace-nowrap text-ds-accent underline underline-offset-2"
              >
                How it works →
              </a>
            </p>
            {/* Both payment rails are live (Paystack card/transfer, and USDT
                TRC-20 via CryptAPI) but the page only ever mentioned Paystack,
                so crypto-first users had no way to know they were catered for
                until they reached checkout. */}
            <ul className="flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-caption text-ink-tertiary">
              {[
                { icon: CreditCard, label: "Card & transfer via Paystack" },
                { icon: Bitcoin, label: "Or pay with USDT (TRC-20)" },
                { icon: Undo2, label: "Cancel anytime" },
                { icon: Banknote, label: "Prices in Nigerian Naira" },
              ].map((c) => (
                <li
                  key={c.label}
                  className="inline-flex items-center gap-1.5 rounded-full border border-outline-subtle bg-surface-raised/60 px-3 py-1.5"
                >
                  <c.icon size={15} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                  {c.label}
                </li>
              ))}
            </ul>
          </div>

          {/* pt-5 leaves room for the featured card's badge to sit above the
              card edge without ever overlapping the plan name — including when
              the grid collapses to one column on mobile. */}
          <div
            id="pricing"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 pt-5 items-stretch"
          >
            {TIER_CATALOG.map((t) => {
              const ui = PLAN_UI[t.key];
              return (
                <div
                  key={t.key}
                  className={`card relative flex h-full flex-col p-6 transition-all duration-200 ${
                    t.featured
                      ? "border-ds-accent ring-1 ring-ds-accent/30 shadow-ds-glow lg:-translate-y-2"
                      : "hover:border-outline-strong"
                  }`}
                >
                  {t.featured && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-ds-full bg-ds-accent px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-ds-accent-fg">
                      Most popular
                    </div>
                  )}

                  {/* Plan name + one-line positioning */}
                  <div className={t.featured ? "mt-1.5" : ""}>
                    <h3 className="font-display text-h3 font-bold text-ink-primary">{t.label}</h3>
                    <p className="mt-0.5 text-caption text-ink-tertiary">{ui.tagline}</p>
                  </div>

                  {/* Price — the anchor of the card, so it gets the most weight */}
                  <div className="mt-5 flex items-baseline gap-1.5">
                    <span
                      className={`font-display text-[34px] leading-none font-extrabold tracking-tight ${
                        t.featured ? "text-brand-gradient" : "text-ink-primary"
                      }`}
                    >
                      {t.price_display.replace("/mo", "")}
                    </span>
                    <span className="text-caption text-ink-tertiary">
                      {t.price_naira === 0 ? "forever" : "/month"}
                    </span>
                  </div>

                  {/* Allowance — the number people actually compare on */}
                  <div className="mt-4 inline-flex w-fit items-center gap-1.5 rounded-lg border border-outline-subtle bg-surface-base/60 px-2.5 py-1.5 text-caption font-semibold text-ink-secondary">
                    <span className="h-1.5 w-1.5 rounded-full bg-ng-green-light" aria-hidden="true" />
                    {t.picks_per_day}
                  </div>

                  {/* Benefits — trimmed to the few that actually differentiate.
                      flex-1 keeps every card the same height whatever the count. */}
                  <ul className="mt-5 flex-1 space-y-2.5 text-[13px] leading-snug text-ink-secondary">
                    {ui.highlights.map((f) => (
                      <li key={f} className="relative pl-5">
                        <span
                          className="absolute left-0 top-[1px] text-ds-accent"
                          aria-hidden="true"
                        ><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
                        {f}
                      </li>
                    ))}
                  </ul>

                  <Link
                    href={t.key === "free" ? "/#signup" : `/subscribe/${t.key}`}
                    className={`mt-6 block w-full rounded-xl py-3 text-center text-body-sm font-semibold transition-all active:scale-[0.98] ${
                      t.featured
                        ? "bg-ds-accent text-ds-accent-fg hover:brightness-[1.08]"
                        : "border border-outline-strong text-ink-primary hover:border-ng-green/60 hover:bg-surface-hover"
                    }`}
                  >
                    {ui.cta}
                  </Link>
                </div>
              );
            })}
          </div>
        </section>
      </Reveal>

      {/* Signup — acquisition only. Asking an existing customer to "join the
          waitlist" for a product they already pay for is the same defect as the
          hero CTA, so signed-in users get a next-step panel instead. The
          section keeps its #signup anchor either way, because the pricing
          cards' "Start Free" button links to it. */}
      <section id="signup" className="py-14 border-t border-outline-subtle">
        {signedIn ? (
          <div className="card p-6 sm:p-8">
            <h2 className="font-display text-ds-xl font-bold text-ds-fg">You&apos;re all set <Hand size={16} strokeWidth={2} aria-hidden="true" /></h2>
            <p className="text-ink-secondary text-body-sm mt-2 max-w-xl leading-relaxed">
              Your picks are refreshed every matchday. Jump straight in, or check how the
              model has been performing lately.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/picks"
                className="inline-flex items-center gap-2 bg-ds-accent text-ds-accent-fg px-5 min-h-[44px] rounded-ds-md text-ds-sm font-semibold hover:brightness-[1.08] transition-[filter] duration-ds"
              >
                <Target size={16} strokeWidth={2} aria-hidden="true" /> Today&apos;s picks <span aria-hidden="true">→</span>
              </Link>
              <Link
                href="/track-record"
                className="inline-flex items-center gap-2 border border-outline-strong px-5 py-3 rounded-xl text-body-sm font-semibold text-ink-primary hover:border-ng-green/40 hover:bg-surface-hover active:scale-[0.97] transition-all"
              >
                <TrendingUp size={16} strokeWidth={2} aria-hidden="true" /> Track record
              </Link>
              <Link
                href="/account"
                className="inline-flex items-center gap-2 border border-outline-strong px-5 py-3 rounded-xl text-body-sm font-semibold text-ink-primary hover:border-ng-green/40 hover:bg-surface-hover active:scale-[0.97] transition-all"
              >
                <Settings size={16} strokeWidth={2} aria-hidden="true" /> Manage plan
              </Link>
            </div>
          </div>
        ) : (
          <>
        <h2 className="font-display text-ds-xl font-bold text-ds-fg"><Rocket size={16} strokeWidth={2} aria-hidden="true" /> Join the launch waitlist</h2>
        <p className="text-ink-secondary text-body-sm mb-6">
          First 500 signups get 3 months of Silver tier free. Data stays in Nigeria.
        </p>
        {signup.code ? (
          <div className="card p-6 space-y-5 animate-slide-up">
            <div>
              <div className="font-display text-h2 font-semibold mb-2">You're in <CheckCircle2 size={16} strokeWidth={2} aria-hidden="true" /></div>
              <div className="text-ink-secondary text-body-sm">
                Every 3 friends who join with your invite code unlocks 1 free week of Silver.
              </div>
              <div className="font-mono text-brand-gradient text-3xl font-bold mt-3 tracking-widest">
                {signup.code}
              </div>
            </div>
            <div className="pt-4 border-t border-outline-subtle space-y-3">
              <div>
                <div className="font-semibold text-ink-primary mb-1">Your shareable link</div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 min-w-0 bg-surface-base border border-outline-subtle rounded-md px-3 py-2 text-caption text-ink-primary break-all">
                    {buildReferralLink(signup.code)}
                  </code>
                  <button
                    onClick={() => navigator.clipboard?.writeText(buildReferralLink(signup.code!)).catch(() => {})}
                    className="bg-surface-base border border-outline-subtle hover:border-outline-strong text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-md transition-colors"
                  >
                    <ClipboardList size={16} strokeWidth={2} aria-hidden="true" /> Copy
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={buildWhatsAppShare(signup.code)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-ds-accent text-ds-accent-fg font-semibold px-4 min-h-[44px] rounded-ds-md hover:brightness-[1.08] transition-[filter] duration-ds text-ds-sm"
                >
                  <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share on WhatsApp
                </a>
                <a
                  href="/settings"
                  className="bg-surface-base border border-outline-subtle hover:border-outline-strong text-ink-primary font-semibold px-4 py-2.5 rounded-lg text-body-sm transition-colors"
                >
                  <Settings size={16} strokeWidth={2} aria-hidden="true" /> Set my preferences →
                </a>
              </div>
            </div>
          </div>
        ) : (
          <form action={submit} className="card p-6 grid md:grid-cols-2 gap-4">
            <Field label="Email*"     name="email"    placeholder="you@example.com" type="email" />
            <Field label="WhatsApp*"  name="whatsapp" placeholder="+234 …" />
            <div className="md:col-span-2">
              <label htmlFor="signup-tier" className="block text-ink-secondary text-caption mb-1.5 uppercase tracking-wide">Tier interest</label>
              <select
                id="signup-tier"
                name="tier"
                className="w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-2.5 text-body-sm text-ink-primary focus:border-ng-green transition-colors"
              >
                {/* Built from TIER_CATALOG, not typed out. Hardcoding drifted
                    from the source of truth in both directions: Silver was
                    advertised "unlimited" when nigeria/paystack.py caps it at
                    10/day, and Gold was advertised 10 when it actually gets 25.
                    Reading the catalog means the price and the allowance can
                    only ever be what the backend enforces. */}
                <option value="">Not sure yet</option>
                {TIER_CATALOG.map((t) => (
                  <option key={t.key} value={t.label}>
                    {t.label} — {t.price_naira === 0 ? "free" : t.price_display} · {t.picks_per_day}
                  </option>
                ))}
              </select>
            </div>
            <label className="md:col-span-2 flex items-start gap-2 text-body-sm text-ink-secondary mt-1">
              <input type="checkbox" required className="mt-1 accent-ng-green" />
              I'm 18+ and understand this is for education and entertainment, not financial advice.
            </label>
            <button
              type="submit"
              className="md:col-span-2 bg-ds-accent text-ds-accent-fg font-semibold min-h-[48px] rounded-ds-md mt-2 shadow-ds-glow hover:brightness-[1.08] transition-[filter] duration-ds"
            >
              Join the waitlist  <Wallet size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <p className="md:col-span-2 text-caption text-ink-tertiary text-center">
              Takes 10 seconds. We'll ask a few more questions after you sign up.
            </p>
            {signup.error && (
              <div className="md:col-span-2 text-danger text-body-sm">{signup.error}</div>
            )}
          </form>
        )}
          </>
        )}
      </section>
    </div>
  );
}

function Stat({ num, label }: { num: React.ReactNode; label: string }) {
  return (
    <div>
      <div className="font-display text-ds-xl font-bold text-ds-fg tabular-nums">{num}</div>
      <div className="text-ink-tertiary text-caption">{label}</div>
    </div>
  );
}

/** Small tinted chip that sits above every new section title — creates
 *  a shared visual rhythm so sections don't feel arbitrarily started. */
function SectionAnchor({ label }: { label: string; tone?: "green" | "info" | "gold" }) {
  // Was a centred, colour-coded pill repeated above every section — the
  // "centred hero + pill badge" pattern, three times over, in three different
  // accents. An eyebrow label does the same job: it names the section without
  // competing with the heading beneath it. `tone` is kept in the signature so
  // callers don't all need editing, but it no longer changes anything.
  return (
    <div className="text-ds-xs font-medium uppercase tracking-wide text-ds-subtle">
      {label}
    </div>
  );
}

interface FeatureItem { icon: LucideIcon; label: string; hint: string }

function FeatureGroup({ tone, header, features }: {
  tone: "green" | "info"; header: string; features: FeatureItem[];
}) {
  return (
    <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-5 space-y-3">
      <div className="text-ds-xs uppercase tracking-wide font-medium text-ds-subtle">
        {header}
      </div>
      <ul className="grid gap-2">
        {features.map((f) => (
          <li key={f.label} className="flex items-center gap-3 py-2 border-b border-ds-border last:border-0">
            <f.icon size={16} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ds-subtle" />
            <div className="min-w-0">
              <div className="text-ds-sm text-ds-fg font-medium leading-tight">{f.label}</div>
              <div className="text-ds-xs text-ds-subtle leading-tight mt-0.5">{f.hint}</div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TrustCheck({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-body-sm text-ink-primary leading-relaxed">
      <span className="shrink-0 mt-0.5 w-4 h-4 rounded-full bg-ng-green/20 border border-ng-green/40 grid place-items-center text-ds-accent text-[10px] font-bold" aria-hidden="true"><Check size={16} strokeWidth={2} aria-hidden="true" /></span>
      <span>{children}</span>
    </li>
  );
}

interface HeroStatProps {
  icon: string;
  value: string;
  label: string;
  accent: "green" | "gold" | "cyan";
}

function HeroStat({ icon, value, label, accent }: HeroStatProps) {
  const accentCls =
    accent === "green" ? "text-ds-accent"
    : accent === "gold"  ? "text-ds-warn"
    : "text-[#7dd3fc]";
  return (
    <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-3.5">
      <div className="flex items-center gap-1.5">
        <span className={`text-body ${accentCls}`} aria-hidden="true">{icon}</span>
        <span className={`font-display text-2xl font-extrabold tabular-nums ${accentCls}`}>{value}</span>
      </div>
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mt-0.5 leading-tight">
        {label}
      </div>
    </div>
  );
}

/**
 * Hero product mockup — live 'Today's AI Pick' card using the real top
 * pick from the model when available, falls back to a static demo pick so
 * the hero always feels populated even during the pre-render.
 */
function HeroPickMockup({ pick }: { pick: Pick | undefined }) {
  // No invented fixture. This rendered a hardcoded Liverpool v Wolves at 83%
  // during pre-render and swapped to the real pick when the fetch landed —
  // visibly changing under the reader, and until it did, the product's
  // headline example was a match that was never predicted. A skeleton says
  // "loading"; a fabricated pick says something untrue.
  if (!pick) {
    return (
      <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-5" aria-hidden="true">
        <div className="h-3 w-24 rounded bg-ds-hover animate-pulse" />
        <div className="mt-4 h-6 w-3/4 rounded bg-ds-hover animate-pulse" />
        <div className="mt-3 h-8 w-40 rounded bg-ds-hover animate-pulse" />
        <div className="mt-5 h-2 w-full rounded bg-ds-hover animate-pulse" />
        <div className="mt-4 h-10 w-full rounded bg-ds-hover animate-pulse" />
      </div>
    );
  }
  const p = pick;
  const pct = Math.round(p.pick_prob * 100);
  // No book price, no edge. This fell back to a hardcoded "+7", which the
  // template then rendered as "++7% edge" beside a bookmaker column showing
  // an em dash — an edge figure invented for a pick with nothing to price
  // against, on the product's front page.
  const edge = p.book_odds ? ((p.pick_prob * p.book_odds - 1) * 100).toFixed(0) : null;

  // A fixture card, not a light show. Was: gradient surface + backdrop blur +
  // two blurred colour orbs + shadow-2xl, with gold, green and blue all
  // competing inside one 400px box. Now a bordered panel — the reference
  // sports products separate with hairlines, not glow.
  return (
    <div className="rounded-ds-lg border border-ds-border bg-ds-raised p-5">
      <div>
        {/* Header — "Today's AI Pick" tag */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 text-ds-xs font-medium text-ds-subtle">
            <span className="w-1.5 h-1.5 rounded-ds-full bg-ds-accent" aria-hidden="true" />
            Today&apos;s pick
          </span>
          <span className="text-ds-xs text-ds-subtle">Live</span>
        </div>

        {/* Match */}
        <div className="flex items-center gap-2 text-caption text-ink-tertiary mb-1">
          <span aria-hidden="true">{p.flag}</span>
          <span className="text-ink-secondary font-semibold">{p.league_name}</span>
        </div>
        <div className="font-display text-h2 font-extrabold text-ink-primary leading-tight">
          {p.home} <span className="text-ink-tertiary text-body font-normal">vs</span> {p.away}
        </div>

        {/* Prediction badge row */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {p.market && (
            <span className="text-ds-xs uppercase tracking-wide px-2 py-0.5 rounded-ds-sm bg-ds-inset border border-ds-border text-ds-subtle font-medium">
              {p.market}
            </span>
          )}
          <span className="text-ds-sm px-2.5 py-1 rounded-ds-md font-semibold bg-ds-accent text-ds-accent-fg">
            {p.selection || `${p.home} to win`}
          </span>
        </div>

        {/* Confidence bar with risk-band tick — number now has meaning at a glance */}
        <div className="mt-4 pt-4 border-t border-outline-subtle/60">
          <div className="flex items-center justify-between text-caption mb-1.5">
            <span className="text-ink-tertiary uppercase tracking-widest font-semibold">AI confidence</span>
            <span className="flex items-center gap-1.5">
              <span className="font-display font-bold text-ds-base tabular-nums text-ds-fg">
                {pct}%
              </span>
              <span className="text-ds-xs font-medium uppercase tracking-wide px-1.5 py-0.5 rounded-ds-sm border border-ds-border text-ds-subtle">
                {pct >= 80 ? "High" : pct >= 65 ? "Strong" : "Moderate"}
              </span>
            </span>
          </div>
          <div className="relative h-1.5 w-full rounded-ds-full bg-ds-inset overflow-hidden">
            <div
              className="h-full rounded-ds-full bg-ds-accent"
              style={{ width: `${pct}%` }}
            />
            {/* Risk-band ticks */}
            <div className="absolute top-0 left-[50%] h-full w-px bg-outline-strong/60" aria-hidden="true" />
            <div className="absolute top-0 left-[65%] h-full w-px bg-outline-strong/60" aria-hidden="true" />
            <div className="absolute top-0 left-[80%] h-full w-px bg-ds-border-strong" aria-hidden="true" />
          </div>
          <div className="flex justify-between text-[9px] text-ink-tertiary mt-1 tabular-nums">
            <span>0</span>
            <span>50%</span>
            <span>65% Strong</span>
            <span>80% High</span>
          </div>
        </div>

        {/* Value narrative strip — reads as a story: fair → book → edge */}
        <div className="mt-4 flex items-center gap-1.5 flex-wrap rounded-2xl border border-outline-subtle bg-surface-base/50 p-2.5">
          <span className="text-[10px] uppercase tracking-widest font-bold text-ink-tertiary">Fair</span>
          <span className="font-display font-bold text-ds-base tabular-nums text-ds-fg">
            {p.fair_odds.toFixed(2)}
          </span>
          <span className="text-ink-tertiary text-caption" aria-hidden="true">→</span>
          <span className="text-[10px] uppercase tracking-widest font-bold text-ink-tertiary">Book</span>
          <span className="font-display font-extrabold text-body tabular-nums text-ink-primary">
            {p.book_odds ? p.book_odds.toFixed(2) : "—"}
          </span>
          <span className="text-ink-tertiary text-caption" aria-hidden="true">→</span>
          {edge !== null && (
            <span className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-ds-sm border border-ds-border text-ds-win text-body-sm font-black tabular-nums">
              {Number(edge) >= 0 ? "+" : ""}{edge}% edge
            </span>
          )}
        </div>

        {/* Bottom CTA */}
        <Link
          href="/picks"
          className="mt-4 block text-center bg-surface-hover border border-outline-subtle hover:border-ng-green/40 text-ink-primary text-caption font-semibold py-2.5 rounded-xl transition-all"
        >
          View analysis →
        </Link>
      </div>
    </div>
  );
}


function Field({
  label, name, placeholder, type = "text",
}: { label: string; name: string; placeholder?: string; type?: string }) {
  return (
    <div>
      <label className="block text-ink-secondary text-caption mb-1.5 uppercase tracking-wide">{label}</label>
      <input
        name={name}
        type={type}
        placeholder={placeholder}
        className="w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-2.5 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green transition-colors"
      />
    </div>
  );
}
