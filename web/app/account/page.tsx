"use client";

import { BookOpen, Bookmark, Brain, ClipboardList, Gem, Goal,
         Rocket, Satellite, Settings, Target, Ticket, TrendingUp, X,
         type LucideIcon, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { getMyReferralCode } from "@/lib/referrals";
import { ReferralCard } from "@/components/account/ReferralCard";
import { formatPickAllowance, tierByKey, type Tier } from "@/lib/tiers";
import { whatsappLink, COMMUNITY_LINK } from "@/lib/whatsapp";
import { MembershipCard, type TierVariant } from "@/components/account/MembershipCard";
import { ToolkitCard } from "@/components/account/ToolkitCard";
import { AccountActionButtons } from "@/components/account/AccountActionButtons";
import { PrioritySupportCard } from "@/components/account/PrioritySupportCard";
import { StatisticsDashboard } from "@/components/account/StatisticsDashboard";
import { AccountDetails } from "@/components/account/AccountDetails";
import { authHeader } from "@/lib/supabase";
import { usePlanPrice, usePricing } from "@/lib/usePricing";
import { formatNaira, weekPassFrom } from "@/lib/pricing";
import { trackUpgradeClick } from "@/lib/upgradeCta";

interface MeResponse {
  exists: boolean;
  tier: string;
  tier_label?: string;
  tier_expires_at: string | null;
  auto_renews?: boolean;
  billing_status?: string | null;
  subscription_tier?: string | null;
  referral_code: string | null;
}

interface BillingPayment {
  reference: string;
  tier: string;
  amount_minor: number;
  currency: string;
  status: string;
  paid_at: string;
  access_until: string | null;
  recurring: boolean;
}

function formatPaymentAmount(payment: BillingPayment): string {
  if (payment.currency.startsWith("USDT")) {
    return `${(payment.amount_minor / 1_000_000).toLocaleString("en-NG", { maximumFractionDigits: 6 })} USDT`;
  }
  if (payment.currency === "NGN") {
    return new Intl.NumberFormat("en-NG", {
      style: "currency", currency: "NGN", maximumFractionDigits: 0,
    }).format(payment.amount_minor / 100);
  }
  return `${(payment.amount_minor / 100).toLocaleString("en-NG")} ${payment.currency}`;
}

function formatPaymentDate(value: string | null): string {
  if (!value) return "Not available";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Not available";
  return parsed.toLocaleDateString("en-NG", {
    day: "numeric", month: "short", year: "numeric",
  });
}

type DashboardTier = Tier | "waitlist";

const TIER_HERO: Record<DashboardTier, {
  emoji: string;
  displayLabel: string;    // "Diamond Membership"
  benefits: string[];
  toolkitTitle: string;
  premium: boolean;
}> = {
  waitlist: {
    emoji: "", displayLabel: "Free Account", premium: false,
    benefits: ["3 daily picks", "5 predictor requests per day", "Public track record"],
    toolkitTitle: "Your toolkit",
  },
  free: {
    emoji: "", displayLabel: "Free Account", premium: false,
    benefits: ["3 daily picks", "5 predictor requests per day", "Public track record"],
    toolkitTitle: "Your toolkit",
  },
  silver: {
    emoji: "", displayLabel: "Silver Membership", premium: false,
    benefits: [
      "10 picks per day", "All prediction markets", "20 Match Predictor analyses/day",
      "Quick Build + Build Your Own (up to 10 legs)", "AI Coach — 10 questions/day", "No ads",
    ],
    toolkitTitle: "Silver toolkit",
  },
  gold: {
    emoji: "", displayLabel: "Gold Membership", premium: false,
    benefits: [
      "25 picks per day", "60 Match Predictor analyses/day", "AI Coach — 30 questions/day", "Match audit — 20/day",
      "Prediction history", "Correlation-adjusted hit chance",
    ],
    toolkitTitle: "Gold toolkit",
  },
  diamond: {
    emoji: "", displayLabel: "Diamond Membership", premium: true,
    benefits: [
      "40 picks per day", "Unlimited Match Predictor analyses", "Diamond Accumulator Lab",
      "Full correct-score breakdown", "AI Coach — 110 questions/day",
    ],
    toolkitTitle: "VIP Toolkit",
  },
};

type CancelReason = "not_winning" | "confusing" | "too_expensive" | "not_using" | "other";

const CANCEL_REASONS: [CancelReason, string][] = [
  ["not_winning", "I'm not winning enough"],
  ["confusing", "It's confusing to use"],
  ["too_expensive", "It costs too much"],
  ["not_using", "I don't use it enough"],
  ["other", "Something else"],
];

export default function AccountPage() {
  const router = useRouter();
  const { user, loading } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [confirmEverywhere, setConfirmEverywhere] = useState(false);
  const [everywhereError, setEverywhereError] = useState<string | null>(null);
  const [myCode, setMyCode] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [cancelState, setCancelState] = useState<"idle" | "working" | "done">("idle");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelAsk, setCancelAsk] = useState(false);
  const [cancelReason, setCancelReason] = useState<CancelReason | "">("");
  const [cancelDetail, setCancelDetail] = useState("");
  const [paymentState, setPaymentState] = useState<"idle" | "working">("idle");
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [billingPayments, setBillingPayments] = useState<BillingPayment[]>([]);
  const [billingState, setBillingState] = useState<"loading" | "ready" | "error">("loading");
  // "pending" → /me still in flight, "ok" → resolved, "error" → fetch failed.
  // Gating the dashboard on this prevents the Free/waitlist skeleton from
  // rendering under a paid user while their tier is still loading.
  // "auth" is separate from "error" on purpose: a 401 is not a server
  // hiccup, and telling someone "your session is fine" when their token is
  // what failed sends them to support instead of to the sign-in button.
  const [meState, setMeState] = useState<"pending" | "ok" | "error" | "auth">("pending");

  // Every magic-link signin lands here (auth/callback defaults `next` to
  // /account), so this is the first screen a new user sees. Show the handbook
  // once, then remember the dismissal. Starts false so SSR and the first client
  // render agree — the effect below reveals it only if it hasn't been dismissed.
  const [showWelcome, setShowWelcome] = useState(false);
  useEffect(() => {
    try {
      setShowWelcome(localStorage.getItem("bankerai:handbook-dismissed") !== "1");
    } catch {
      /* private mode / storage blocked — just leave it hidden */
    }
  }, []);
  const dismissWelcome = () => {
    setShowWelcome(false);
    try {
      localStorage.setItem("bankerai:handbook-dismissed", "1");
    } catch {
      /* non-fatal — the card simply reappears next visit */
    }
  };

  useEffect(() => {
    if (!loading && !user) router.replace("/login?next=/account");
  }, [loading, user, router]);

  useEffect(() => {
    setMyCode(getMyReferralCode());
  }, []);

  useEffect(() => {
    if (!user?.email) return;
    const em = user.email;
    setMeState("pending");
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
    authHeader().then((h) => fetch(`${apiUrl.replace(/\/$/, "")}/me?email=${encodeURIComponent(em)}`, { cache: "no-store", headers: h }))
      .then((r) => (r.status === 401 ? "auth" : r.ok ? r.json() : null))
      .then((d: MeResponse | "auth" | null) => {
        if (d === "auth") { setMeState("auth"); }
        else if (d) {
          setMe(d);
          if (d.referral_code) setMyCode(d.referral_code);
          setMeState("ok");
        }
        else { setMeState("error"); }
      })
      .catch((err) => {
        console.error("[/account] /me fetch failed", err);
        setMeState("error");
      });
  }, [user?.email]);

  async function loadBillingHistory() {
    if (!user?.email) return;
    setBillingState("loading");
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
      const response = await fetch(`${apiUrl.replace(/\/$/, "")}/billing/history?limit=20`, {
        cache: "no-store",
        headers: await authHeader(),
      });
      if (response.status === 401) throw new Error("Sign in again to view payment history.");
      if (!response.ok) throw new Error("Payment history is temporarily unavailable.");
      const body = await response.json();
      setBillingPayments(Array.isArray(body?.payments) ? body.payments : []);
      setBillingState("ready");
    } catch {
      setBillingState("error");
    }
  }

  useEffect(() => {
    void loadBillingHistory();
    // The signed-in email is the complete ownership boundary for this list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email]);

  function retryMe() {
    if (!user?.email) return;
    const em = user.email;
    setMeState("pending");
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
    authHeader().then((h) => fetch(`${apiUrl.replace(/\/$/, "")}/me?email=${encodeURIComponent(em)}`, { cache: "no-store", headers: h }))
      .then((r) => (r.status === 401 ? "auth" : r.ok ? r.json() : null))
      .then((d) => {
        if (d === "auth") setMeState("auth");
        else if (d) {
          setMe(d);
          if (d.referral_code) setMyCode(d.referral_code);
          setMeState("ok");
        }
        else setMeState("error");
      })
      .catch(() => setMeState("error"));
  }

  async function signOut() {
    setSigningOut(true);
    try {
      // This device only. signOut() defaults to scope "global", which
      // revoked the account's sessions on every device: signing out in one
      // browser logged the owner out on their phone (23 Nov 2026).
      await getSupabase().auth.signOut({ scope: "local" });
      router.replace("/");
    } finally {
      setSigningOut(false);
    }
  }

  // Every device: revokes the account's refresh tokens on Supabase, so other
  // phones and browsers cannot renew their session. For a lost phone or a
  // shared password. Deliberately a second, confirmed action: "Sign out" is
  // this device only since 23 Nov 2026 (docs/security checklist A-4).
  async function signOutEverywhere() {
    setSigningOut(true);
    setEverywhereError(null);
    try {
      const { error } = await getSupabase().auth.signOut({ scope: "global" });
      if (error) throw error;
      router.replace("/");
    } catch {
      setEverywhereError("Could not sign out other devices. Check your connection and try again.");
      setSigningOut(false);
    }
  }

  async function cancelRenewal() {
    if (!user?.email || cancelState !== "idle") return;
    setCancelState("working");
    setCancelError(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
      const response = await fetch(`${apiUrl.replace(/\/$/, "")}/subscribe/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({
          email: user.email,
          reason: cancelReason || undefined,
          reason_detail: cancelReason === "other" && cancelDetail.trim() ? cancelDetail.trim().slice(0, 300) : undefined,
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(typeof body.detail === "string" ? body.detail : "Could not cancel renewal.");
      }
      setCancelAsk(false);
      setCancelState("done");
      setMe((current) => current ? { ...current, auto_renews: false } : current);
    } catch (error) {
      setCancelState("idle");
      setCancelError(error instanceof Error ? error.message : "Could not cancel renewal.");
    }
  }

  async function managePayment() {
    if (!user?.email || paymentState === "working") return;
    setPaymentState("working");
    setPaymentError(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";
      const response = await fetch(`${apiUrl.replace(/\/$/, "")}/subscribe/manage`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ email: user.email }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || typeof body.url !== "string") {
        throw new Error(typeof body.detail === "string" ? body.detail : "Could not open payment management.");
      }
      window.location.assign(body.url);
    } catch (error) {
      setPaymentState("idle");
      setPaymentError(error instanceof Error ? error.message : "Could not open payment management.");
    }
  }

  if (loading || !user) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 space-y-4" role="status" aria-label="Loading account">
        <div className="h-8 w-56 bg-surface-hover/60 rounded-lg animate-pulse" />
        <div className="h-40 bg-surface-hover/60 rounded-3xl animate-pulse" />
        <div className="h-32 bg-surface-hover/60 rounded-3xl animate-pulse" />
      </div>
    );
  }

  // Wait for /me before deciding which tier dashboard to render — otherwise
  // a Gold/Diamond user briefly sees the Free dashboard while the tier fetch
  // is in flight, which reads to them as "your plan reset to Free".
  if (meState === "pending") {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 space-y-4" role="status" aria-label="Loading membership">
        <div className="h-8 w-64 bg-surface-hover/60 rounded-lg animate-pulse" />
        <div className="h-40 bg-surface-hover/60 rounded-3xl animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {[0,1,2,3,4,5].map((i) => (
            <div key={i} className="h-24 bg-surface-hover/60 rounded-2xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (meState === "auth") {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="font-display text-h2 font-bold text-ink-primary">
          Please sign in again
        </div>
        <p className="text-ink-secondary text-body-sm max-w-md mx-auto">
          Your sign-in has expired. Signing in again takes about ten seconds —
          we&apos;ll email you a 6-digit code.
        </p>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          {/* A button, not a link to /login. The browser still holds the
              rejected session, so /login saw a signed-in user and sent the
              reader straight back here: tapping "Sign in" looked like it did
              nothing (owner, 23 Nov 2026). Drop the stale session on this
              device first, then go to the login page. */}
          <button
            type="button"
            onClick={async () => {
              try { await getSupabase().auth.signOut({ scope: "local" }); } catch { /* already gone */ }
              router.push("/login?next=/account");
            }}
            className="motion-press min-h-11 inline-flex items-center bg-ds-accent text-ds-accent-fg font-semibold px-5 py-3 rounded-xl hover:brightness-[1.08] transition-all"
          >
            Sign in
          </button>
          <button
            onClick={retryMe}
            className="motion-press min-h-11 border border-outline-strong text-ink-primary font-semibold px-5 py-3 rounded-xl hover:bg-surface-hover transition-all"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (meState === "error") {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="text-3xl"><Satellite size={16} strokeWidth={2} aria-hidden="true" /></div>
        <div className="font-display text-h2 font-bold text-ink-primary">
          We couldn't reach your account
        </div>
        <p className="text-ink-secondary text-body-sm max-w-md mx-auto">
          Your session is fine — the server hiccuped while looking up your subscription.
          Retry, and if it keeps failing, WhatsApp us.
        </p>
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <button
            onClick={retryMe}
            className="motion-press min-h-11 bg-gradient-brand text-white font-semibold px-5 py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"
          >
            Retry
          </button>
          <a
            href={whatsappLink(`Hi BankerAI — my account page won't load. My email is ${user.email}.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="motion-press min-h-11 inline-flex items-center border border-outline-strong text-ink-primary font-semibold px-5 py-3 rounded-xl hover:bg-surface-hover transition-all"
          >
            WhatsApp support
          </a>
        </div>
      </div>
    );
  }

  const created = user.created_at ? new Date(user.created_at) : null;
  // "New here?" is for new accounts. A member since 1 October was still
  // being sent to the handbook a month later.
  const isNewAccount = created != null && Date.now() - created.getTime() < 14 * 24 * 3600 * 1000;
  const lastSignIn = user.last_sign_in_at ? new Date(user.last_sign_in_at) : null;
  const referredBy = (user.user_metadata?.referred_by as string) || null;

  // Normalise + validate the tier so a stray "Gold" / "GOLD" / "silver "
  // from the DB doesn't fall through to the waitlist dashboard.
  const rawTier = (me?.tier || "waitlist").toString().trim().toLowerCase();
  const tierKey: DashboardTier = (
    ["waitlist", "free", "silver", "gold", "diamond"].includes(rawTier)
      ? rawTier
      : "waitlist"
  ) as DashboardTier;
  const hero = TIER_HERO[tierKey] ?? TIER_HERO.waitlist;
  const tierConfig = tierByKey(tierKey === "waitlist" ? "free" : tierKey);
  const isPaid = tierKey === "silver" || tierKey === "gold" || tierKey === "diamond";
  const isDiamond = tierKey === "diamond";
  const paymentNeedsAction = me?.billing_status === "past_due";
  const subscriptionTier = (
    ["silver", "gold", "diamond"].includes(me?.subscription_tier || "")
      ? me?.subscription_tier
      : (isPaid ? tierKey : null)
  ) as "silver" | "gold" | "diamond" | null;
  const memberSince = created?.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" }) ?? null;
  const accessUntil = me?.tier_expires_at
    ? new Date(me.tier_expires_at).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })
    : null;
  const firstName = (user.email?.split("@")[0] || "").split(/[._-]+/)[0].replace(/\b\w/g, (c) => c.toUpperCase());

  const toolkit = buildToolkit(tierKey);

  return (
    <div className={`relative max-w-4xl mx-auto px-4 py-8 sm:py-10 space-y-8 ${
      isDiamond ? "diamond-dashboard" : ""
    }`}>
      {/* Diamond-only aurora background — subtle radial glow that sits behind
          the whole page so the tier feels genuinely elevated, not just
          re-skinned. Purely decorative. */}
      {isDiamond && (
        <div
          className="fixed inset-0 -z-10 pointer-events-none opacity-40"
          style={{
            background:
              "radial-gradient(ellipse 800px 400px at 50% 0%, rgba(103,232,249,0.10) 0%, transparent 60%), radial-gradient(ellipse 600px 300px at 50% 100%, rgba(250,204,21,0.06) 0%, transparent 60%)",
          }}
          aria-hidden="true"
        />
      )}

      {/* Hero */}
      <header className="space-y-2">
        <div className="flex items-center gap-2 flex-wrap">
          <h1 className={`font-display text-h1 font-extrabold ${
            isDiamond
              ? "bg-gradient-to-r from-cyan-100 via-white to-gold bg-clip-text text-transparent"
              : "text-ink-primary"
          }`}>
            {hero.emoji} {hero.displayLabel}
          </h1>
          {/* No plan pill here: the heading already names the plan, and the
              card below shows it again with its status. */}
        </div>
        <p className="text-body-sm text-ink-secondary max-w-2xl leading-relaxed">
          Welcome back{firstName ? `, ${firstName}` : ""}. Review your plan, daily allowances,
          account activity and available tools in one place.
        </p>
        {(memberSince || accessUntil) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-tertiary mt-1">
            {memberSince && (<span>Member since <span className="text-ink-secondary font-semibold">{memberSince}</span></span>)}
            {accessUntil && (
              <span>{me?.auto_renews && !paymentNeedsAction ? "Renews" : "Access until"}{" "}
                <span className="text-ink-secondary font-semibold">{accessUntil}</span>
              </span>
            )}
          </div>
        )}
      </header>

      {paymentNeedsAction && (
        <section
          role="alert"
          className="rounded-2xl border border-danger/50 bg-danger/10 p-5 space-y-3"
        >
          <div>
            <h2 className="font-display text-xl font-bold text-ink-primary">Your renewal needs attention</h2>
            <p className="text-body-sm text-ink-secondary mt-1 leading-relaxed">
              Paystack could not complete the monthly payment. BankerAI will not make extra
              charge attempts this billing cycle. Your existing paid access remains available
              {accessUntil ? ` until ${accessUntil}` : " until the current paid period ends"}.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={managePayment}
              disabled={paymentState === "working"}
              className="motion-press min-h-11 rounded-xl bg-gradient-brand px-5 py-3 font-semibold text-white disabled:opacity-50"
            >
              {paymentState === "working" ? "Opening Paystack…" : "Update payment method"}
            </button>
            {subscriptionTier && (
              <Link
                href={`/subscribe/${subscriptionTier}`}
                className="motion-press inline-flex min-h-11 items-center justify-center rounded-xl border border-outline-strong px-5 py-3 font-semibold text-ink-primary hover:bg-surface-hover"
              >
                Renew now
              </Link>
            )}
          </div>
          {paymentError && <p role="alert" className="text-caption text-danger">{paymentError}</p>}
        </section>
      )}

      {/* First-run pointer to the handbook. This is the landing screen after a
          magic-link signin, so it's the last moment before someone starts
          using the product with no idea how picks are chosen. */}
      {showWelcome && isNewAccount && (
        <div className="relative flex items-start gap-4 p-4 rounded-2xl border border-gold/40 bg-gold/10">
          <span className="shrink-0 w-11 h-11 rounded-xl bg-gold/20 border border-gold/40 grid place-items-center text-2xl" aria-hidden="true"><BookOpen size={16} strokeWidth={2} aria-hidden="true" /></span>
          <div className="flex-1 min-w-0 pr-6">
            <div className="font-display font-bold text-ink-primary">
              New here? Start with the handbook
            </div>
            <p className="text-body-sm text-ink-secondary mt-0.5 leading-relaxed">
              A 5-minute read on how BankerAI models matches, estimates fair probabilities
              and publishes accountable picks before kickoff.
            </p>
            <a
              href="/handbook"
              className="inline-flex min-h-11 items-center gap-1 mt-3 text-ds-warn font-semibold text-body-sm hover:text-ds-warn/80 transition-colors"
            >
              Read the handbook <span aria-hidden="true">→</span>
            </a>
          </div>
          <button
            type="button"
            onClick={dismissWelcome}
            aria-label="Dismiss handbook tip"
            className="motion-press absolute top-2 right-2 w-11 h-11 grid place-items-center rounded-lg text-ink-tertiary hover:text-ink-primary hover:bg-surface-hover transition-all"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Membership card — tier variant drives its own visual identity */}
      <MembershipCard
        tierLabel={hero.displayLabel.replace(/ (Account|Membership)$/, "")}
        emoji={hero.emoji}
        isActive={isPaid}
        accessUntil={accessUntil}
        autoRenews={Boolean(me?.auto_renews && !paymentNeedsAction)}
        billingCycle={paymentNeedsAction
          ? "Payment action required"
          : me?.auto_renews ? "Monthly" : isPaid ? "Current access" : undefined}
        // A paid plan's tools are listed, with links, in the toolkit below;
        // the same five lines here said it twice.
        benefits={isPaid ? [] : hero.benefits}
        usageLabel={tierConfig ? formatPickAllowance(tierConfig) : undefined}
        variant={(tierKey === "waitlist" ? "free" : tierKey) as TierVariant}
      />

      <a
        href={COMMUNITY_LINK}
        target="_blank"
        rel="noopener noreferrer"
        className="motion-press flex items-center gap-4 p-4 rounded-2xl border border-ng-green/30 bg-ng-green/8 hover:bg-ng-green/15 transition-colors min-h-[48px]"
      >
        <span className="shrink-0 w-10 h-10 rounded-xl bg-ng-green/15 border border-ng-green/40 grid place-items-center text-ds-accent" aria-hidden="true">
          <Users size={18} strokeWidth={2} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-ink-primary text-body-sm">Join the community</span>
          <span className="block text-caption text-ink-tertiary">
            Open the public BankerAI group on WhatsApp.
          </span>
        </span>
        <span className="shrink-0 text-ds-accent" aria-hidden="true">→</span>
      </a>

      {/* Statistics dashboard */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink-primary">Account overview</h2>
          <p className="text-caption text-ink-tertiary mt-0.5">Your usage and the settled public record.</p>
        </div>
        <StatisticsDashboard
          email={user.email || ""}
          tierExpiresAt={me?.tier_expires_at ?? null}
          premium={hero.premium}
        />
      </section>

      {/* Plan toolkit */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink-primary">{hero.toolkitTitle}</h2>
          <p className="text-caption text-ink-tertiary mt-0.5">
            Tools currently available on your plan.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {toolkit.map((t) => (
            <ToolkitCard
              key={t.title}
              icon={<t.icon size={22} strokeWidth={2} aria-hidden="true" />}
              title={t.title}
              desc={t.desc}
              status={t.status}
              action={t.action}
              href={t.href}
              premium={hero.premium && t.premium}
            />
          ))}
        </div>
      </section>

      {/* Keep recovery and cancellation available after a failed renewal even
          when the paid entitlement itself has already expired. */}
      {(isPaid || Boolean(me?.auto_renews) || paymentNeedsAction) && (
        <section className="space-y-3">
          <AccountActionButtons
            onChangePlan={() => router.push("/pricing")}
            onUpdatePayment={me?.auto_renews
              ? managePayment
              : () => window.open(whatsappLink(`Hi BankerAI — ${user.email}. I need payment help.`), "_blank")}
            onBillingHistory={() => document.getElementById("payment-history")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            onCancel={me?.auto_renews ? () => setCancelAsk(true) : undefined}
            cancelling={cancelState === "working"}
            cancelled={cancelState === "done"}
            paymentLabel={me?.auto_renews ? "Manage payment method" : "Payment help"}
            paymentDescription={me?.auto_renews
              ? "Open Paystack securely to update your card"
              : "Contact support about a payment method"}
            paymentWorking={paymentState === "working"}
          />
          {cancelAsk && cancelState !== "done" && (
            <form
              onSubmit={(event) => { event.preventDefault(); void cancelRenewal(); }}
              className="space-y-3 rounded-2xl border border-outline-strong bg-surface-raised p-4"
              aria-labelledby="cancel-ask-title"
            >
              <h3 id="cancel-ask-title" className="font-semibold text-ink-primary">Cancel future renewals?</h3>
              <p className="text-body-sm text-ink-secondary">
                Your current access stays active until {accessUntil ?? "the end of the paid period"}. Nothing else is charged.
              </p>
              <fieldset className="space-y-1">
                <legend className="mb-1 text-body-sm text-ink-secondary">
                  What&apos;s the main reason? <span className="text-ink-tertiary">Optional, and it helps us fix it.</span>
                </legend>
                {CANCEL_REASONS.map(([value, label]) => (
                  <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-ds-md px-2 text-body-sm text-ink-primary hover:bg-surface-hover">
                    <input
                      type="radio"
                      name="cancel-reason"
                      value={value}
                      checked={cancelReason === value}
                      onChange={() => setCancelReason(value)}
                      className="h-4 w-4 shrink-0 accent-ds-accent"
                    />
                    {label}
                  </label>
                ))}
                {cancelReason === "other" && (
                  <input
                    id="cancel-reason-detail"
                    aria-label="Tell us more"
                    value={cancelDetail}
                    maxLength={300}
                    onChange={(event) => setCancelDetail(event.target.value)}
                    placeholder="Tell us more (optional)"
                    className="mt-1 min-h-11 w-full rounded-ds-md border border-outline-strong bg-surface-base px-3 text-body-sm text-ink-primary"
                  />
                )}
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={cancelState === "working"}
                  className="inline-flex min-h-11 items-center rounded-ds-md border border-danger px-4 text-body-sm font-semibold text-danger disabled:opacity-60"
                >
                  {cancelState === "working" ? "Cancelling…" : "Cancel renewal"}
                </button>
                <button
                  type="button"
                  onClick={() => setCancelAsk(false)}
                  className="inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-4 text-body-sm font-semibold text-ds-accent-fg"
                >
                  Keep my plan
                </button>
              </div>
            </form>
          )}
          {cancelState === "done" && (
            <p role="status" className="text-caption text-ds-accent text-center">
              Future renewals are cancelled. Your current access remains active until {accessUntil ?? "the end of the paid period"}.
            </p>
          )}
          {cancelError && <p role="alert" className="text-caption text-danger text-center">{cancelError}</p>}
          {!paymentNeedsAction && paymentError && (
            <p role="alert" className="text-caption text-danger text-center">{paymentError}</p>
          )}
          {!me?.auto_renews && cancelState !== "done" && (
            <p className="text-caption text-ink-tertiary text-center">
              No recurring renewal is attached to this account.
            </p>
          )}
        </section>
      )}

      {(billingState !== "ready" || billingPayments.length > 0) && (
        <section id="payment-history" aria-labelledby="payment-history-title" className="scroll-mt-24 space-y-3">
          <div>
            <h2 id="payment-history-title" className="font-display text-xl font-bold text-ink-primary">Payment history</h2>
            <p className="mt-0.5 text-caption text-ink-tertiary">
              Your settled BankerAI payments. Keep the reference if you contact support.
            </p>
          </div>
          <div className="overflow-hidden rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm">
            {billingState === "loading" ? (
              <div className="p-5 text-body-sm text-ink-tertiary" role="status">Loading payment history…</div>
            ) : billingState === "error" ? (
              <div className="p-5 space-y-3" role="alert">
                <p className="text-body-sm text-ink-secondary">Payment history could not be loaded right now.</p>
                <button
                  type="button"
                  onClick={() => void loadBillingHistory()}
                  className="motion-press min-h-11 rounded-xl border border-outline-strong px-4 py-2 text-body-sm font-semibold text-ink-primary hover:bg-surface-hover"
                >
                  Retry
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-outline-subtle">
                {billingPayments.map((payment) => {
                  const compactReference = payment.reference.length > 24
                    ? `${payment.reference.slice(0, 10)}…${payment.reference.slice(-8)}`
                    : payment.reference;
                  return (
                    <li key={payment.reference} className="p-4 sm:p-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold capitalize text-ink-primary">{payment.tier} plan</span>
                            <span className="rounded-md border border-ds-accent/30 bg-ds-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-ds-accent">
                              Paid
                            </span>
                          </div>
                          <p className="mt-1 text-caption text-ink-tertiary">
                            {formatPaymentDate(payment.paid_at)} · {payment.recurring ? "Monthly subscription" : "One-off payment"}
                          </p>
                          {payment.access_until && (
                            <p className="mt-1 text-caption text-ink-tertiary">Access through {formatPaymentDate(payment.access_until)}</p>
                          )}
                        </div>
                        <div className="sm:text-right">
                          <div className="font-display text-lg font-bold text-ink-primary">{formatPaymentAmount(payment)}</div>
                          <button
                            type="button"
                            onClick={() => void navigator.clipboard.writeText(payment.reference)}
                            className="mt-1 inline-flex min-h-11 items-center font-mono text-[11px] text-ink-tertiary underline underline-offset-2 hover:text-ink-primary"
                            aria-label={`Copy payment reference ${payment.reference}`}
                            title={payment.reference}
                          >
                            {compactReference} · Copy
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Priority support */}
      <PrioritySupportCard userEmail={user.email || ""} premium={hero.premium} />

      {/* Upgrade CTA — hidden on Diamond */}
      {!isDiamond && (
        <UpgradeCTA currentTier={tierKey} email={user.email} />
      )}

      {/* Referral */}
      {myCode && (
        <ReferralCard code={myCode} className="bg-surface-raised/60 backdrop-blur-sm" />
      )}

      {/* Account details */}
      <AccountDetails rows={[
        { label: "Name",         value: firstName || "—" },
        { label: "Email",        value: user.email || "—" },
        { label: "Member ID",    value: user.id, mono: true },
        { label: "Plan",         value: hero.displayLabel },
        { label: me?.auto_renews ? "Renewal date" : "Access until", value: accessUntil ?? "—" },
        { label: "Billing", value: isPaid ? (me?.auto_renews ? "Paystack recurring" : "No recurring renewal") : "—" },
        ...(referredBy ? [{ label: "Referred by", value: <span className="font-mono text-ds-accent">{referredBy}</span> }] : []),
        ...(lastSignIn ? [{ label: "Last sign-in", value: lastSignIn.toLocaleString("en-NG") }] : []),
      ]} />

      {/* Sign out */}
      <div className="text-center pt-2">
        <button
          onClick={signOut}
          disabled={signingOut}
          className="motion-press min-h-11 bg-surface-raised border border-outline-strong text-ink-primary hover:border-danger hover:text-danger font-semibold px-6 py-3 rounded-xl transition-colors disabled:opacity-50 duration-200"
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
        <div className="mt-3">
          {!confirmEverywhere ? (
            <button
              type="button"
              onClick={() => setConfirmEverywhere(true)}
              disabled={signingOut}
              className="min-h-11 px-3 text-body-sm text-ink-tertiary underline underline-offset-2 hover:text-ink-primary disabled:opacity-50"
            >
              Sign out of all devices
            </button>
          ) : (
            <div role="group" aria-label="Confirm sign out of all devices" className="mx-auto max-w-md rounded-xl border border-outline-strong bg-surface-raised p-4 text-left">
              <p className="text-body-sm text-ink-secondary leading-relaxed">
                This signs you out on every phone and browser, including this one. Other devices
                lose access within the hour, and you sign in again wherever you use BankerAI.
                Use it if you lost a phone or shared your password.
              </p>
              {everywhereError && <p role="alert" className="mt-2 text-body-sm text-danger">{everywhereError}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={signOutEverywhere}
                  disabled={signingOut}
                  className="min-h-11 rounded-lg bg-danger px-4 text-body-sm font-semibold text-white disabled:opacity-50"
                >
                  {signingOut ? "Signing out…" : "Sign out everywhere"}
                </button>
                <button
                  type="button"
                  onClick={() => { setConfirmEverywhere(false); setEverywhereError(null); }}
                  disabled={signingOut}
                  className="min-h-11 rounded-lg border border-outline-strong px-4 text-body-sm font-semibold text-ink-primary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- Toolkit */

import type { ToolStatus } from "@/components/account/ToolkitCard";

interface ToolkitItem {
  icon: LucideIcon;
  title: string;
  desc: string;
  status: ToolStatus;
  action: string;
  href: string;
  premium?: boolean;
}

function buildToolkit(tier: DashboardTier): ToolkitItem[] {
  const savedPicks: ToolkitItem = {
    icon: Bookmark,
    title: "Saved Picks",
    desc: "Revisit picks you bookmarked and see each result after grading.",
    status: "available",
    action: "Open",
    href: "/saved-picks",
  };
  if (tier === "diamond") {
    return [
      savedPicks,
      { icon: Rocket, title: "Diamond Accumulator Lab", desc: "Compare 5, 8, 10 or 15-leg approaches and replace individual selections.", status: "available", action: "Launch", href: "/accumulator", premium: true },
      { icon: TrendingUp, title: "Correct-score breakdown", desc: "Review every scoreline to 5–5, the top 10 fair odds and exact total goals.", status: "available", action: "Open", href: "/predict", premium: true },
      { icon: Brain, title: "AI Coach", desc: "Ask up to 110 football-analysis questions per day.", status: "available", action: "Open", href: "/coach", premium: true },
      { icon: Target, title: "40 daily picks", desc: "Open the full Diamond pick allowance and supported markets.", status: "available", action: "Launch", href: "/picks" },
      { icon: Ticket, title: "Accumulator Builder", desc: "Use Quick Build or choose every leg yourself, up to 10 legs.", status: "available", action: "Launch", href: "/accumulator" },
      { icon: ClipboardList, title: "Bet Tracker", desc: "Sync your private prices, stakes and results across signed-in devices.", status: "available", action: "Open", href: "/tracker" },
    ];
  }
  if (tier === "gold") {
    return [
      savedPicks,
      { icon: Ticket, title: "Accumulator Builder", desc: "Use Quick Build or choose every leg yourself, up to 10 legs.", status: "available", action: "Launch", href: "/accumulator" },
      { icon: Target, title: "25 daily picks", desc: "Open the Gold pick allowance and supported markets.", status: "available", action: "Launch", href: "/picks" },
      { icon: Goal, title: "Match Predictor", desc: predictorToolkitDescription("gold"), status: "available", action: "Open", href: "/predict" },
      { icon: Brain, title: "AI Coach", desc: "Ask up to 30 football-analysis questions per day.", status: "available", action: "Open", href: "/coach" },
      { icon: ClipboardList, title: "Match audit", desc: "Audit up to 20 bet-slip images per day from the picks page.", status: "available", action: "Open", href: "/picks" },
      { icon: TrendingUp, title: "Prediction history", desc: "Review settled predictions in the public track record.", status: "available", action: "Review", href: "/track-record" },
      { icon: ClipboardList, title: "Bet Tracker", desc: "Sync your private prices, stakes and results across signed-in devices.", status: "available", action: "Open", href: "/tracker" },
    ];
  }
  if (tier === "silver") {
    return [
      savedPicks,
      { icon: Target, title: "10 daily picks", desc: "Open the Silver pick allowance and all supported markets.", status: "available", action: "Launch", href: "/picks" },
      { icon: Goal, title: "Match Predictor", desc: predictorToolkitDescription("silver"), status: "available", action: "Open", href: "/predict" },
      { icon: Ticket, title: "Accumulator Builder", desc: "Use Quick Build or choose every leg yourself, up to 10 legs.", status: "available", action: "Launch", href: "/accumulator" },
      { icon: Brain, title: "AI Coach", desc: "Ask up to 10 football-analysis questions per day.", status: "available", action: "Open", href: "/coach" },
      { icon: ClipboardList, title: "Bet Tracker", desc: "Sync your private prices, stakes and results across signed-in devices.", status: "available", action: "Open", href: "/tracker" },
    ];
  }
  return [
    savedPicks,
    { icon: Target, title: "3 daily picks", desc: "Review the current Free pick allowance.", status: "available", action: "Launch", href: "/picks" },
    { icon: Goal, title: "Match Predictor", desc: predictorToolkitDescription("free"), status: "available", action: "Open", href: "/predict" },
    { icon: Settings, title: "Preferences", desc: "Set your favourite leagues and risk profile.", status: "available", action: "Open", href: "/settings" },
    { icon: ClipboardList, title: "Bet Tracker", desc: "Track locally while signed out or sync after signing in.", status: "available", action: "Open", href: "/tracker" },
    { icon: TrendingUp, title: "See paid tiers", desc: "Compare current allowances, features and live prices.", status: "available", action: "Compare", href: "/pricing" },
  ];
}

function predictorToolkitDescription(tier: Tier): string {
  const config = tierByKey(tier);
  if (!config || config.predicts_scope === "unlimited" || config.predicts_per_day == null) {
    return "Analyse unlimited unique fixtures each day.";
  }
  return `Analyse up to ${config.predicts_per_day} unique fixtures per day.`;
}

/* ------------------------------------------------------------------ Upgrade */

function UpgradeCTA({ currentTier, email }: { currentTier: DashboardTier; email?: string | null }) {
  const next: Tier = currentTier === "silver" ? "gold" : currentTier === "gold" ? "diamond" : "silver";
  const meta = tierByKey(next);
  const currentPrice = usePlanPrice(next);
  const week = weekPassFrom(usePricing(), next);
  if (!meta) return null;
  return (
    <div className="relative overflow-hidden rounded-3xl border-2 border-dashed border-gold/40 bg-gradient-glow p-5 text-center space-y-3">
      <div className="text-2xl"><Gem size={16} strokeWidth={2} aria-hidden="true" /></div>
      <div className="font-display font-bold text-ink-primary text-lg">
        Ready for {meta.label}?
      </div>
      <div className="text-ink-secondary text-body-sm max-w-md mx-auto">
        Unlock {formatPickAllowance(meta)} and the features listed for {meta.label}.
      </div>
      <Link
        href={`/subscribe/${next}`}
        onClick={() => trackUpgradeClick({ placement: "account_upgrade", plan: "month", tier: next, email })}
        className="motion-press inline-flex min-h-11 items-center bg-gradient-brand text-white font-semibold px-5 py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"
      >
        Upgrade to {meta.label} · {currentPrice}
      </Link>
      {week && (
        <div>
          <Link
            href={`/subscribe/${next}?plan=week`}
            onClick={() => trackUpgradeClick({ placement: "account_upgrade", plan: "week", tier: next, email })}
            className="inline-flex min-h-11 items-center text-body-sm font-semibold text-ds-accent hover:underline"
          >
            Or {formatNaira(week.price)} for {week.days} days, paid once →
          </Link>
        </div>
      )}
    </div>
  );
}
