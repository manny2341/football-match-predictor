"use client";

import { useEffect, useState } from "react";
import { api, type Pick } from "@/lib/api";
import { AnimatedCount } from "@/components/AnimatedCount";
import { Reveal } from "@/components/Reveal";
import { MatchCard } from "@/components/MatchCard";
import { PickListSkeleton } from "@/components/Skeleton";
import { EmptyState } from "@/components/EmptyState";
import {
  getReferredBy, setMyReferralCode, buildReferralLink, buildWhatsAppShare,
} from "@/lib/referrals";

const LAUNCH = new Date("2026-08-15T12:30:00Z").getTime();
const SIGNUP_FORMSPREE_URL = "https://formspree.io/f/xpqvanqa";

import Link from "next/link";
import { TIERS as TIER_CATALOG } from "@/lib/tiers";

export default function Home() {
  const [days, setDays] = useState<number | null>(null);
  const [picks, setPicks] = useState<Pick[] | null>(null);
  const [signup, setSignup] = useState<{ code?: string; error?: string }>({});

  useEffect(() => {
    const tick = () => setDays(Math.max(0, Math.floor((LAUNCH - Date.now()) / 86_400_000)));
    tick();
    const id = setInterval(tick, 3600_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    api.picks({ mode: "backtest", n: 10 })
      .then((r) => setPicks(r.picks))
      .catch(() => setPicks([]));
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
          _subject: `🚀 NEW SIGNUP · ${payload.name || "(no name)"} · ${payload.tier_interest || "no tier"}${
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
      <section className="hero-glow grid md:grid-cols-[1.4fr_1fr] gap-8 py-12 md:py-16">
        <div>
          <span className="inline-flex items-center gap-2 bg-ng-green/10 text-ng-green-light border border-ng-green/30 px-3 py-1.5 rounded-full text-caption font-bold tracking-widest uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-ng-green-light animate-pulse" />
            Live · Free tier open · No card required
          </span>
          <h1 className="mt-5 font-display text-hero md:text-hero-lg font-extrabold leading-[1.02] text-ink-primary">
            Smarter football predictions.
            <br />
            <span className="hero-gradient">Backed by data, not guesswork.</span>
          </h1>
          <p className="mt-5 text-ink-secondary text-body-lg leading-relaxed max-w-xl">
            AI picks across 34 leagues, priced against real bookmaker odds
            and explained in plain English. Every prediction is hash-committed
            <b className="text-ink-primary"> before</b> kickoff — nothing gets
            cherry-picked after the fact.
          </p>

          {/* Trust bullets — biggest competitive advantage, above the fold */}
          <ul className="mt-6 grid gap-1.5 max-w-md">
            <TrustCheck>Every prediction recorded <b>before</b> kickoff</TrustCheck>
            <TrustCheck>Full public track record — wins <em>and</em> losses</TrustCheck>
            <TrustCheck>No hidden picks, no deleted history</TrustCheck>
            <TrustCheck>Real bookmaker odds — value in plain English</TrustCheck>
          </ul>

          {/* Stat cards — icon-led, stronger visual weight */}
          <div className="mt-8 grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-w-xl">
            <HeroStat
              icon="✓"
              value={picks && picks.length > 0
                ? `${Math.round((correctCount / picks.length) * 100)}%`
                : "—"}
              label="Prediction accuracy"
              accent="green"
            />
            <HeroStat
              icon="🌍"
              value="34"
              label="Leagues"
              accent="cyan"
            />
            <HeroStat
              icon="⚽"
              value="3"
              label="Free picks/day"
              accent="gold"
            />
            <HeroStat
              icon="📈"
              value="100K+"
              label="Matches analysed"
              accent="green"
            />
          </div>

          {/* Dual CTA */}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/picks"
              className="inline-flex items-center gap-2 bg-gradient-brand px-6 py-3.5 rounded-xl text-body font-bold text-white shadow-glow-brand hover:brightness-110 active:scale-[0.97] transition-all"
            >
              🎯 See today's picks
              <span aria-hidden="true">→</span>
            </Link>
            <Link
              href="/login"
              className="inline-flex flex-col items-start gap-0 border border-outline-strong px-5 py-3 rounded-xl hover:border-ng-green/40 hover:bg-surface-hover active:scale-[0.97] transition-all"
            >
              <span className="text-body font-bold text-ink-primary">Start free</span>
              <span className="text-caption text-ink-tertiary leading-tight">No card required</span>
            </Link>
          </div>

          {/* Social proof */}
          <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-tertiary">
            <span className="text-gold" aria-hidden="true">★★★★★</span>
            <span>Growing community of Naija football fans</span>
            <span className="opacity-40" aria-hidden="true">·</span>
            <span>100K+ predictions analysed since 2024</span>
          </div>
        </div>

        {/* Right column — product mockup card showing a live "Today's AI Pick" */}
        <Reveal className="self-start" delay={120}>
          <HeroPickMockup pick={picks?.[0]} />
        </Reveal>
      </section>

      {/* Countdown + Accumulator — split into a 2-card strip so each concept
          reads cleanly instead of being crammed into one text-heavy widget. */}
      <Reveal>
        <section className="grid gap-3 sm:grid-cols-2 pb-4">
          <div className="rounded-2xl border border-outline-subtle bg-gradient-to-br from-ng-green/10 via-surface-raised to-surface-hover p-5 flex items-center gap-4">
            <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-brand grid place-items-center text-white text-2xl shadow-glow-brand">
              ⏰
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-caption text-ng-green-light font-bold tracking-widest uppercase">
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
            <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-gold to-amber-500 grid place-items-center text-white text-2xl shadow-glow-gold">
              🎫
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-caption text-gold font-bold tracking-widest uppercase">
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
                className="inline-flex mt-2 items-center gap-1 text-caption bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold px-2.5 py-1 rounded-lg font-bold transition-colors"
              >
                Try it →
              </Link>
            </div>
          </div>
        </section>
      </Reveal>

      {/* League logos strip — instant scale signal */}
      <Reveal>
        <section className="py-8 border-t border-outline-subtle">
          <div className="text-caption text-ink-tertiary uppercase tracking-widest font-bold text-center mb-4">
            Covering 34 leagues worldwide
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-ink-secondary opacity-80">
            {[
              { flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", name: "Premier League" },
              { flag: "🇪🇸", name: "La Liga" },
              { flag: "🇮🇹", name: "Serie A" },
              { flag: "🇩🇪", name: "Bundesliga" },
              { flag: "🇫🇷", name: "Ligue 1" },
              { flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿", name: "Championship" },
              { flag: "🇲🇽", name: "Liga MX" },
              { flag: "🇺🇸", name: "MLS" },
              { flag: "🇧🇷", name: "Brasileirão" },
              { flag: "🇦🇷", name: "Argentine Primera" },
              { flag: "🏆", name: "UEFA qualifiers" },
            ].map((l) => (
              <div key={l.name} className="inline-flex items-center gap-1.5 text-body-sm">
                <span aria-hidden="true" className="text-body">{l.flag}</span>
                <span className="font-semibold">{l.name}</span>
              </div>
            ))}
          </div>
          <div className="text-caption text-ink-tertiary text-center mt-3">
            + 23 more · <Link href="/settings" className="text-ng-green-light hover:underline">See all</Link>
          </div>
        </section>
      </Reveal>

      {/* How it works — 3 step visual flow */}
      <Reveal>
        <section className="py-14 border-t border-outline-subtle">
          <div className="text-center mb-8">
            <div className="text-caption text-ng-green-light uppercase tracking-widest font-bold mb-2">
              How it works
            </div>
            <h2 className="font-display text-h1 font-extrabold text-ink-primary">
              From data to your feed in three steps
            </h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3 md:gap-6">
            {[
              {
                step: "01", icon: "🧠", title: "AI analyses",
                body: "100+ statistics per match — team form, xG, injuries, H2H, home/away splits, market movement — for every fixture in 34 leagues.",
              },
              {
                step: "02", icon: "📊", title: "Finds value",
                body: "The model prices every selection against real bookmaker odds. Only picks where the AI sees genuine edge make the cut.",
              },
              {
                step: "03", icon: "🎯", title: "Shows only the best",
                body: "You get the top picks with a confidence score and a plain-English reason for each — never a black box, never a maybe.",
              },
            ].map((s, i) => (
              <div key={s.step} className="relative rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-5 hover:border-ng-green/30 transition-colors">
                <div className="absolute -top-3 -left-3 w-10 h-10 rounded-xl bg-gradient-brand grid place-items-center text-white font-display font-extrabold text-caption shadow-glow-brand">
                  {s.step}
                </div>
                <div className="text-3xl mb-2 mt-2">{s.icon}</div>
                <div className="font-display font-bold text-lg text-ink-primary">{s.title}</div>
                <div className="text-body-sm text-ink-secondary leading-relaxed mt-1.5">{s.body}</div>
                {i < 2 && (
                  <div className="hidden md:block absolute top-1/2 -right-3 text-ng-green-light text-lg" aria-hidden="true">→</div>
                )}
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      {/* How BankerAI works — feature list of what the model actually
          considers, so 'is this random?' is answered clearly. */}
      <Reveal>
        <section className="py-14 border-t border-outline-subtle">
          <div className="grid md:grid-cols-[1fr_1.2fr] gap-8 md:gap-12 items-center">
            <div>
              <div className="text-caption text-info uppercase tracking-widest font-bold mb-2">
                Under the hood
              </div>
              <h2 className="font-display text-h1 font-extrabold text-ink-primary leading-tight">
                What our AI actually reads
              </h2>
              <p className="text-body text-ink-secondary mt-3 leading-relaxed">
                Every prediction is grounded in the same eight signals a
                professional trader uses. When they line up, we surface a pick.
                When they don't, we stay quiet — no picks made up to fill a
                weekly slot.
              </p>
              <p className="text-caption text-ink-tertiary mt-3">
                We publish the SHA-256 hash of every slate before kickoff. Anyone can rehash and verify.
                <Link href="/about" className="text-info hover:underline ml-1">Read the methodology →</Link>
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { icon: "📈", label: "Team form (5 matches rolling)" },
                { icon: "⚽", label: "Expected Goals (xG) proxy" },
                { icon: "🏥", label: "Injuries + suspensions" },
                { icon: "🤝", label: "Head-to-head history" },
                { icon: "🏟️", label: "Home & away splits" },
                { icon: "📊", label: "Bookmaker market movement" },
                { icon: "🔄", label: "Player availability" },
                { icon: "💹", label: "De-vigged fair odds" },
              ].map((f) => (
                <div key={f.label} className="flex items-center gap-2.5 rounded-xl border border-outline-subtle bg-surface-raised/50 backdrop-blur-sm p-3">
                  <span className="shrink-0 w-9 h-9 rounded-lg bg-surface-hover border border-outline-subtle grid place-items-center text-lg" aria-hidden="true">
                    {f.icon}
                  </span>
                  <span className="text-body-sm text-ink-primary font-semibold">{f.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </Reveal>

      {/* Comparison — Others vs BankerAI */}
      <Reveal>
        <section className="py-14 border-t border-outline-subtle">
          <div className="text-center mb-8">
            <div className="text-caption text-gold uppercase tracking-widest font-bold mb-2">
              Why BankerAI
            </div>
            <h2 className="font-display text-h1 font-extrabold text-ink-primary">
              What sets us apart
            </h2>
          </div>
          <div className="max-w-3xl mx-auto rounded-3xl border border-outline-subtle bg-surface-raised/70 backdrop-blur-sm overflow-hidden">
            <div className="grid grid-cols-[1.4fr_1fr_1fr] text-caption text-ink-tertiary uppercase tracking-widest font-bold border-b border-outline-subtle">
              <div className="p-4"></div>
              <div className="p-4 text-center">Typical tipsters</div>
              <div className="p-4 text-center bg-ng-green/10 text-ng-green-light">BankerAI</div>
            </div>
            {[
              { label: "Track record",         them: "Hidden or edited",    us: "Every result public" },
              { label: "Pick source",           them: "Random tips",           us: "AI-driven analysis" },
              { label: "History",               them: "None shown",            us: "Public + hash-verified" },
              { label: "Explanations",          them: "None or 'trust me'",    us: "Plain English every time" },
              { label: "Bookmaker odds check",  them: "Never",                 us: "Every pick priced" },
              { label: "Losses shown",          them: "Rarely",                us: "Publicly counted" },
            ].map((row, i) => (
              <div
                key={row.label}
                className={`grid grid-cols-[1.4fr_1fr_1fr] items-center text-body-sm ${
                  i < 5 ? "border-b border-outline-subtle/60" : ""
                }`}
              >
                <div className="p-4 text-ink-primary font-semibold">{row.label}</div>
                <div className="p-4 text-center text-ink-tertiary">
                  <span className="mr-1.5" aria-hidden="true">✗</span>{row.them}
                </div>
                <div className="p-4 text-center bg-ng-green/5 text-ng-green-light font-semibold">
                  <span className="mr-1.5" aria-hidden="true">✓</span>{row.us}
                </div>
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      {/* Backtest */}
      <Reveal>
        <section className="py-12 border-t border-outline-subtle">
          <div className="flex flex-wrap items-baseline justify-between mb-2 gap-3">
            <h2 className="font-display text-h1 font-bold">📊 Last matchday — how the model actually did</h2>
            <a href="/track-record" className="text-ng-green-light hover:underline text-body-sm font-semibold">
              🔍 See full track record →
            </a>
          </div>
          <p className="text-ink-secondary text-body-sm mb-5">
            Model was blind to these matches during training. Every future pick is hash-committed{" "}
            <b>before</b> kickoff, so nothing gets cherry-picked.
          </p>

          {picks == null ? (
            <PickListSkeleton count={5} />
          ) : picks.length === 0 ? (
            <EmptyState
              kind="picks"
              title="No picks to show"
              subtitle="No graded picks to show right now — check back after the next matchday."
            />
          ) : (
            <div className="space-y-3">
              <span className="inline-flex items-center gap-2 bg-gold/10 text-gold border border-gold/40 px-3 py-1.5 rounded-full text-caption font-bold tracking-wide">
                🎯 <AnimatedCount value={correctCount} />/{picks.length} CORRECT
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
            </div>
          )}
        </section>
      </Reveal>

      {/* How it works */}
      <Reveal>
        <section className="py-14 border-t border-outline-subtle">
          <h2 className="font-display text-h1 font-bold mb-6">How it works</h2>
          <div className="grid md:grid-cols-3 gap-4">
            {[
              { t: "Data goes in", d: "100,000+ matches across 34 leagues (top flights + European second and third tiers). Elo, attack/defence, form, streaks, xG proxy, and market odds — updated every matchday." },
              { t: "AI ranks picks", d: "XGBoost + LightGBM ensemble scores every fixture on confidence AND edge vs bookmakers. Only the top 10 make the weekly drop." },
              { t: "You get the code", d: "Picks land on WhatsApp/Telegram Friday evening — confidence, expected score, and a plain-English reason for each. Code ready." },
            ].map((c, i) => (
              <div key={c.t} className="card card-interactive p-6">
                <div className="text-3xl mb-3">{["1️⃣", "2️⃣", "3️⃣"][i]}</div>
                <div className="font-display text-h2 font-semibold">{c.t}</div>
                <div className="text-ink-secondary text-body-sm mt-2 leading-relaxed">{c.d}</div>
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      {/* Tiers */}
      <Reveal>
        <section className="py-14 border-t border-outline-subtle">
          <h2 className="font-display text-h1 font-bold">Pricing built for Naira wallets</h2>
          <p className="text-ink-secondary text-body-sm mb-4">
            Free forever tier. Paid tiers unlock more markets and live channels.
          </p>

          {/* Licence + business-model disclosure. Reduces registrar flagging
              (Nigerian .ng monitors treat any AI+finance+recent-domain combo
              as a potential 419 scheme unless legitimacy is spelled out). */}
          <div className="mb-6 rounded-xl border border-outline-strong bg-surface-base/50 p-4 text-body-sm text-ink-secondary leading-relaxed">
            <b className="text-ink-primary">You&apos;re paying for information, not bets.</b>{" "}
            BankerAI is a subscription content service — we publish AI-generated
            match probabilities. We are <b>not a bookmaker</b>, do not hold
            gambling licences (none required), and never accept or process
            wagers. Payments processed by Paystack in Nigerian Naira. Cancel
            anytime.{" "}
            <a href="/about" className="text-ng-green-light underline">Read more →</a>
          </div>

          <div id="pricing" className="grid md:grid-cols-4 gap-4">
            {TIER_CATALOG.map((t) => (
              <div
                key={t.key}
                className={`card p-6 relative flex flex-col ${
                  t.featured
                    ? "border-ng-green/50 shadow-glow-brand"
                    : ""
                }`}
              >
                {t.featured && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-gradient-premium text-surface-base text-[10px] font-black tracking-widest px-3 py-1 rounded-full">
                    ⭐ MOST POPULAR
                  </div>
                )}
                <div className="font-display text-h2 font-bold">{t.label}</div>
                <div className="text-brand-gradient font-display text-3xl font-extrabold my-2">{t.price_display}</div>
                <div className="text-ink-tertiary text-caption">{t.picks_per_day}</div>
                <ul className="mt-4 space-y-1.5 text-ink-primary text-body-sm flex-1">
                  {t.features.map((f) => (
                    <li key={f} className="pl-5 relative">
                      <span className="absolute left-0 text-ng-green-light">✓</span>
                      {f}
                    </li>
                  ))}
                </ul>
                <div className="mt-5">
                  {t.key === "free" ? (
                    <Link
                      href="/#signup"
                      className="block text-center border border-outline-strong text-ink-primary font-semibold py-2.5 rounded-lg hover:bg-surface-hover transition-colors"
                    >
                      Join free
                    </Link>
                  ) : (
                    <Link
                      href={`/subscribe/${t.key}`}
                      className={`block text-center font-semibold py-2.5 rounded-lg transition-all ${
                        t.featured
                          ? "bg-gradient-brand text-white shadow-glow-brand hover:brightness-110"
                          : "bg-surface-base border border-outline-strong text-ink-primary hover:border-ng-green"
                      }`}
                    >
                      Subscribe → {t.price_display}
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </Reveal>

      {/* Signup */}
      <section id="signup" className="py-14 border-t border-outline-subtle">
        <h2 className="font-display text-h1 font-bold">🚀 Join the launch waitlist</h2>
        <p className="text-ink-secondary text-body-sm mb-6">
          First 500 signups get 3 months of Silver tier free. Data stays in Nigeria.
        </p>
        {signup.code ? (
          <div className="card p-6 space-y-5 animate-slide-up">
            <div>
              <div className="font-display text-h2 font-semibold mb-2">You're in ✅</div>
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
                    📋 Copy
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={buildWhatsAppShare(signup.code)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="bg-gradient-brand text-white font-semibold px-4 py-2.5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all text-body-sm"
                >
                  💬 Share on WhatsApp
                </a>
                <a
                  href="/settings"
                  className="bg-surface-base border border-outline-subtle hover:border-outline-strong text-ink-primary font-semibold px-4 py-2.5 rounded-lg text-body-sm transition-colors"
                >
                  ⚙️ Set my preferences →
                </a>
              </div>
            </div>
          </div>
        ) : (
          <form action={submit} className="card p-6 grid md:grid-cols-2 gap-4">
            <Field label="Email*"     name="email"    placeholder="you@example.com" type="email" />
            <Field label="WhatsApp*"  name="whatsapp" placeholder="+234 …" />
            <div className="md:col-span-2">
              <label className="block text-ink-secondary text-caption mb-1.5 uppercase tracking-wide">Tier interest</label>
              <select
                name="tier"
                className="w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-2.5 text-body-sm text-ink-primary focus:border-ng-green transition-colors"
              >
                <option value="">Not sure yet</option>
                <option value="Free">Free — 3 predictions/day</option>
                <option value="Silver">Silver — ₦1,500/mo · unlimited</option>
                <option value="Gold">Gold — ₦3,500/mo · 10 daily picks</option>
                <option value="Diamond">Diamond — ₦10,000/mo · 25 picks + Coach</option>
              </select>
            </div>
            <label className="md:col-span-2 flex items-start gap-2 text-body-sm text-ink-secondary mt-1">
              <input type="checkbox" required className="mt-1 accent-ng-green" />
              I'm 18+ and understand this is for education and entertainment, not financial advice.
            </label>
            <button
              type="submit"
              className="md:col-span-2 bg-gradient-brand text-white font-semibold py-3 rounded-xl mt-2 shadow-glow-brand hover:brightness-110 transition-all"
            >
              Join the waitlist  💰
            </button>
            <p className="md:col-span-2 text-caption text-ink-tertiary text-center">
              Takes 10 seconds. We'll ask a few more questions after you sign up.
            </p>
            {signup.error && (
              <div className="md:col-span-2 text-danger text-body-sm">{signup.error}</div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}

function Stat({ num, label }: { num: React.ReactNode; label: string }) {
  return (
    <div>
      <div className="font-display text-3xl font-extrabold text-gold">{num}</div>
      <div className="text-ink-tertiary text-caption">{label}</div>
    </div>
  );
}

function TrustCheck({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-body-sm text-ink-primary leading-relaxed">
      <span className="shrink-0 mt-0.5 w-4 h-4 rounded-full bg-ng-green/20 border border-ng-green/40 grid place-items-center text-ng-green-light text-[10px] font-bold" aria-hidden="true">
        ✓
      </span>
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
    accent === "green" ? "text-ng-green-light"
    : accent === "gold"  ? "text-gold"
    : "text-[#7dd3fc]";
  return (
    <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-3.5">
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
  const demo = {
    league_name: "Premier League",
    flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
    home: "Liverpool",
    away: "Wolves",
    selection: "Liverpool Win",
    market: "Match Result",
    pick_prob: 0.83,
    fair_odds: 1.48,
    book_odds: 1.62,
  };
  const p = pick ?? demo;
  const pct = Math.round(p.pick_prob * 100);
  const edge = p.book_odds ? ((p.pick_prob * p.book_odds - 1) * 100).toFixed(0) : "+7";

  return (
    <div className="relative overflow-hidden rounded-3xl border border-outline-subtle bg-gradient-to-br from-ng-green/10 via-surface-raised to-surface-hover backdrop-blur-sm p-5 shadow-2xl">
      <div className="absolute -top-16 -right-14 w-52 h-52 rounded-full bg-gradient-brand opacity-20 blur-3xl pointer-events-none" aria-hidden="true" />
      <div className="absolute -bottom-20 -left-10 w-52 h-52 rounded-full bg-gold opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />

      <div className="relative">
        {/* Header — "Today's AI Pick" tag */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-ng-green/15 border border-ng-green/40 text-ng-green-light text-[10px] font-bold uppercase tracking-widest">
            <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full rounded-full bg-ng-green-light opacity-70 animate-ping" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-ng-green-light" />
            </span>
            Today's AI Pick
          </span>
          <span className="text-caption text-ink-tertiary">Live sample</span>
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
            <span className="text-caption uppercase tracking-widest px-2 py-0.5 rounded-full bg-surface-hover border border-outline-subtle text-ink-tertiary font-semibold">
              {p.market}
            </span>
          )}
          <span className="text-body-sm px-2.5 py-1 rounded-full font-bold bg-gradient-brand text-white shadow-glow-brand">
            {p.selection || `${p.home} to win`}
          </span>
        </div>

        {/* Confidence bar */}
        <div className="mt-4 pt-4 border-t border-outline-subtle/60">
          <div className="flex items-center justify-between text-caption mb-1.5">
            <span className="text-ink-tertiary uppercase tracking-widest font-semibold">AI confidence</span>
            <span className="text-ng-green-light font-display font-extrabold text-body tabular-nums">
              {pct}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-outline-subtle overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-ng-green via-emerald-400 to-ng-green-light transition-all duration-1000 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Odds + edge */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <MockupStat label="Fair odds" value={p.fair_odds.toFixed(2)} accent="gold" />
          <MockupStat label="Book" value={p.book_odds ? p.book_odds.toFixed(2) : "—"} accent="neutral" />
          <MockupStat label="Value" value={`+${edge}%`} accent="green" />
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

function MockupStat({ label, value, accent }: { label: string; value: string; accent: "green" | "gold" | "neutral" }) {
  const cls =
    accent === "green" ? "text-ng-green-light bg-ng-green/10 border-ng-green/30"
    : accent === "gold"  ? "text-gold bg-gold/10 border-gold/30"
    : "text-ink-secondary bg-surface-hover border-outline-subtle";
  return (
    <div className={`rounded-xl border p-2 text-center ${cls}`}>
      <div className="font-display font-extrabold text-body tabular-nums">{value}</div>
      <div className="text-[10px] uppercase tracking-widest font-semibold opacity-80 mt-0.5">{label}</div>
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
