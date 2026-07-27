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
      {/* Hero — proof-led. One primary CTA (see today's picks), one soft
          secondary (login/join). Stats row leads with the actual last-matchday
          hit rate so visitors see the product working, not marketing puffery. */}
      <section className="hero-glow grid md:grid-cols-[1.4fr_1fr] gap-8 py-12 md:py-20">
        <div>
          <span className="inline-flex items-center gap-2 bg-ng-green/10 text-ng-green-light border border-ng-green/30 px-3 py-1.5 rounded-full text-caption font-bold tracking-widest uppercase">
            <span className="w-1.5 h-1.5 rounded-full bg-ng-green-light animate-pulse" />
            LIVE · FREE TIER OPEN · NO CARD REQUIRED
          </span>
          <h1 className="mt-5 font-display text-hero md:text-hero-lg font-extrabold leading-[1.02] hero-gradient">
            See the game<br />before it plays
          </h1>
          <p className="mt-5 text-ink-secondary text-body-lg leading-relaxed max-w-xl">
            AI football picks across 34 leagues — top flights plus European
            second and third tiers — each priced against real bookmaker odds
            and explained in plain English. Verified track record.
            No black boxes, no gut feels.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-6 max-w-md">
            <Stat
              num={picks && picks.length > 0
                ? <><AnimatedCount value={correctCount} />/{picks.length}</>
                : <>—</>}
              label="Last matchday · correct"
            />
            <Stat num={<AnimatedCount value={34} />} label="Leagues covered" />
            <Stat num={<>3<span className="text-body-lg text-ink-tertiary">/day</span></>} label="Free predictions" />
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/picks"
              className="inline-flex items-center gap-2 bg-gradient-brand px-6 py-3.5 rounded-xl text-body font-bold text-white shadow-glow-brand hover:brightness-110 transition-all"
            >
              🎯 See today's picks
              <span aria-hidden="true">→</span>
            </Link>
            <Link
              href="/login"
              className="text-body-sm text-ink-secondary font-semibold hover:text-ink-primary transition-colors px-2 py-2"
            >
              or sign up free →
            </Link>
          </div>
        </div>

        <Reveal className="self-start" delay={120}>
          <div className="card p-6 space-y-6 relative overflow-hidden">
            <div className="absolute -top-16 -right-16 w-40 h-40 bg-gradient-brand opacity-20 blur-3xl rounded-full" />
            <div className="relative">
              <div className="text-ng-green-light text-caption font-bold tracking-widest uppercase mb-2">
                ⏰ EPL 2026/27 KICKOFF
              </div>
              <div className="font-display text-white font-extrabold text-6xl leading-none tabular-nums">
                {days != null ? <AnimatedCount value={days} /> : "…"}
                <span className="text-body-lg text-ink-tertiary font-normal ml-2">days</span>
              </div>
              <div className="text-ink-secondary text-body-sm mt-3 leading-relaxed">
                Opening weekend fixtures already loaded and priced.
                Sign up now and your feed's ready before the whistle blows.
              </div>
            </div>
            <div className="pt-5 border-t border-outline-subtle relative">
              <div className="text-gold text-caption font-bold tracking-widest uppercase">🎫 BUILT FOR NAIJA</div>
              <div className="font-semibold mt-2">Accumulator builder</div>
              <div className="text-ink-secondary text-body-sm mt-1 leading-relaxed">
                Tell us how many legs + target odds. We build the slip from the
                week's strongest picks — WhatsApp ready.
              </div>
              <Link
                href="/accumulator"
                className="inline-flex mt-3 bg-gold/15 hover:bg-gold/25 border border-gold/40 text-gold px-3 py-1.5 rounded-lg text-caption font-bold transition-colors"
              >
                Try the builder →
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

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
