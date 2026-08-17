"use client";

import { BookOpen, Brain, ClipboardList, Gem, Gift, Goal, MessageCircle,
         Phone, Rocket, Satellite, Settings, Target, Ticket, TrendingUp, X,
         type LucideIcon, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { getMyReferralCode, buildReferralLink, buildWhatsAppShare } from "@/lib/referrals";
import { tierByKey, type Tier } from "@/lib/tiers";
import { whatsappLink, COMMUNITY_LINK } from "@/lib/whatsapp";
import { MembershipCard, type TierVariant } from "@/components/account/MembershipCard";
import { ToolkitCard } from "@/components/account/ToolkitCard";
import { AccountActionButtons } from "@/components/account/AccountActionButtons";
import { PrioritySupportCard } from "@/components/account/PrioritySupportCard";
import { StatisticsDashboard } from "@/components/account/StatisticsDashboard";
import { AccountDetails } from "@/components/account/AccountDetails";
import { authHeader } from "@/lib/supabase";

interface MeResponse {
  exists: boolean;
  tier: string;
  tier_label?: string;
  tier_expires_at: string | null;
  referral_code: string | null;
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
    benefits: ["3 free predictions per day", "Community WhatsApp channel", "Basic dashboard"],
    toolkitTitle: "Your toolkit",
  },
  free: {
    emoji: "", displayLabel: "Free Account", premium: false,
    benefits: ["3 free predictions per day", "Community WhatsApp channel", "Basic dashboard"],
    toolkitTitle: "Your toolkit",
  },
  silver: {
    emoji: "", displayLabel: "Silver Membership", premium: false,
    benefits: [
      "10 picks per day", "All 40+ markets", "Unlimited predictions",
      "WhatsApp VIP group", "No ads",
    ],
    toolkitTitle: "Silver toolkit",
  },
  gold: {
    emoji: "", displayLabel: "Gold Membership", premium: false,
    benefits: [
      "25 picks per day", "Booking codes", "Accumulator builder",
      "Telegram VIP", "Odds alerts", "Priority WhatsApp",
    ],
    toolkitTitle: "Gold toolkit",
  },
  diamond: {
    emoji: "", displayLabel: "Diamond Membership", premium: true,
    benefits: [
      "40 picks per day", "Dream Payout Builder", "Monthly 1-on-1 strategy call",
      "Monthly review credit", "VIP AI Coach", "Priority support",
      "Private WhatsApp access",
    ],
    toolkitTitle: "VIP Toolkit",
  },
};

export default function AccountPage() {
  const router = useRouter();
  const { user, loading } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [myCode, setMyCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);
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
        else if (d) { setMe(d); setMeState("ok"); }
        else { setMeState("error"); }
      })
      .catch((err) => {
        console.error("[/account] /me fetch failed", err);
        setMeState("error");
      });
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
        else if (d) { setMe(d); setMeState("ok"); }
        else setMeState("error");
      })
      .catch(() => setMeState("error"));
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await getSupabase().auth.signOut();
      router.replace("/");
    } finally {
      setSigningOut(false);
    }
  }

  if (loading || !user) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 space-y-4">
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
      <div className="max-w-4xl mx-auto px-4 py-16 space-y-4">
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
          <Link
            href="/login?next=/account"
            className="motion-press bg-ds-accent text-ds-accent-fg font-semibold px-5 py-2.5 rounded-xl hover:brightness-[1.08] transition-all"
          >
            Sign in
          </Link>
          <button
            onClick={retryMe}
            className="motion-press border border-outline-strong text-ink-primary font-semibold px-5 py-2.5 rounded-xl hover:bg-surface-hover transition-all"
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
            className="motion-press bg-gradient-brand text-white font-semibold px-5 py-2.5 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"
          >
            Retry
          </button>
          <a
            href={whatsappLink(`Hi BankerAI — my account page won't load. My email is ${user.email}.`)}
            target="_blank"
            rel="noopener noreferrer"
            className="motion-press border border-outline-strong text-ink-primary font-semibold px-5 py-2.5 rounded-xl hover:bg-surface-hover transition-all"
          >
            WhatsApp support
          </a>
        </div>
      </div>
    );
  }

  const created = user.created_at ? new Date(user.created_at) : null;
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
  const memberSince = created?.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" }) ?? null;
  const renewsOn = me?.tier_expires_at
    ? new Date(me.tier_expires_at).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })
    : null;
  const firstName = (user.email?.split("@")[0] || "").split(/[._-]+/)[0].replace(/\b\w/g, (c) => c.toUpperCase());

  const toolkit = buildToolkit(tierKey, user.email || "");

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
          {isPaid && (
            <span className={`inline-flex items-center gap-1.5 text-caption font-bold uppercase tracking-widest px-2 py-0.5 rounded-md border ${
              isDiamond
                ? "bg-cyan-500/10 text-cyan-200 border-cyan-300/40"
                : "bg-ng-green/10 text-ds-accent border-ng-green/40"
            }`}>
              {tierKey}
            </span>
          )}
        </div>
        <p className="text-body-sm text-ink-secondary max-w-2xl leading-relaxed">
          Welcome back{firstName ? `, ${firstName}` : ""}. Manage your exclusive tools, premium insights, and
          {isPaid ? " VIP membership benefits" : " membership options"} from one place.
        </p>
        {(memberSince || renewsOn) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-tertiary mt-1">
            {memberSince && (<span>Member since <span className="text-ink-secondary font-semibold">{memberSince}</span></span>)}
            {renewsOn && (<span>Renews <span className="text-ink-secondary font-semibold">{renewsOn}</span></span>)}
          </div>
        )}
      </header>

      {/* First-run pointer to the handbook. This is the landing screen after a
          magic-link signin, so it's the last moment before someone starts
          using the product with no idea how picks are chosen. */}
      {showWelcome && (
        <div className="relative flex items-start gap-4 p-4 rounded-2xl border border-gold/40 bg-gold/10">
          <span className="shrink-0 w-11 h-11 rounded-xl bg-gold/20 border border-gold/40 grid place-items-center text-2xl" aria-hidden="true"><BookOpen size={16} strokeWidth={2} aria-hidden="true" /></span>
          <div className="flex-1 min-w-0 pr-6">
            <div className="font-display font-bold text-ink-primary">
              New here? Start with the handbook
            </div>
            <p className="text-body-sm text-ink-secondary mt-0.5 leading-relaxed">
              A 5-minute read on how BankerAI models a match, prices every market and only
              flags a pick when the bookmaker&apos;s price is wrong.
            </p>
            <a
              href="/handbook"
                            className="inline-flex items-center gap-1.5 mt-2.5 text-ds-warn font-semibold text-body-sm hover:text-ds-warn/80 transition-colors"
            >
              Read the handbook <span aria-hidden="true">→</span>
            </a>
          </div>
          <button
            type="button"
            onClick={dismissWelcome}
            aria-label="Dismiss handbook tip"
            className="motion-press absolute top-3 right-3 w-8 h-8 grid place-items-center rounded-lg text-ink-tertiary hover:text-ink-primary hover:bg-surface-hover transition-all"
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
        renewsOn={renewsOn}
        billingCycle={isPaid ? "Monthly" : undefined}
        benefits={hero.benefits}
        usageLabel={tierConfig ? `${tierConfig.picks_per_day}` : undefined}
        variant={(tierKey === "waitlist" ? "free" : tierKey) as TierVariant}
      />

      {/* The membership card above lists "Community WhatsApp channel" as a
          benefit. It said so in three places while the link existed nowhere,
          so the promise had nothing behind it. This is the thing it promises. */}
      <a
        href={COMMUNITY_LINK}
        target="_blank"
        rel="noopener noreferrer"
        className="motion-press flex items-center gap-3.5 p-4 rounded-2xl border border-ng-green/30 bg-ng-green/8 hover:bg-ng-green/15 transition-colors min-h-[48px]"
      >
        <span className="shrink-0 w-10 h-10 rounded-xl bg-ng-green/15 border border-ng-green/40 grid place-items-center text-ds-accent" aria-hidden="true">
          <Users size={18} strokeWidth={2} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-ink-primary text-body-sm">Join the community</span>
          <span className="block text-caption text-ink-tertiary">
            Included with your plan — talk football with other members.
          </span>
        </span>
        <span className="shrink-0 text-ds-accent" aria-hidden="true">→</span>
      </a>

      {/* Statistics dashboard */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink-primary">Your performance</h2>
          <p className="text-caption text-ink-tertiary mt-0.5">Live numbers from the model + your usage.</p>
        </div>
        <StatisticsDashboard
          email={user.email || ""}
          tierExpiresAt={me?.tier_expires_at ?? null}
          premium={hero.premium}
        />
      </section>

      {/* VIP toolkit */}
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink-primary">{hero.toolkitTitle}</h2>
          <p className="text-caption text-ink-tertiary mt-0.5">
            {isDiamond
              ? "Your exclusive Diamond tools. Claim what's yours this month."
              : "Everything your plan unlocks — tap to jump in."}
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

      {/* Membership actions (paid only) */}
      {isPaid && (
        <section className="space-y-3">
          <AccountActionButtons
            onManageSub={() => window.open(whatsappLink(`Hi BankerAI — ${user.email}. I'd like to manage my subscription.`), "_blank")}
            onUpdatePayment={() => window.open(whatsappLink(`Hi BankerAI — ${user.email}. I need to update my payment method.`), "_blank")}
            onBillingHistory={() => window.open(whatsappLink(`Hi BankerAI — ${user.email}. Please send my billing history / invoices.`), "_blank")}
            onPause={() => window.open(whatsappLink(`Hi BankerAI — ${user.email}. I'd like to pause my membership for a month.`), "_blank")}
            onCancel={() => window.open(whatsappLink(`Hi BankerAI — ${user.email}. I'd like to cancel my membership.`), "_blank")}
          />
          <p className="text-caption text-ink-tertiary text-center">
            All account actions go through our support team so we can confirm and process instantly.
          </p>
        </section>
      )}

      {/* Priority support */}
      <PrioritySupportCard userEmail={user.email || ""} premium={hero.premium} />

      {/* Upgrade CTA — hidden on Diamond */}
      {!isDiamond && (
        <UpgradeCTA currentTier={tierKey} />
      )}

      {/* Referral */}
      {myCode && (
        <section className="rounded-2xl border border-ng-green/30 bg-surface-raised/60 backdrop-blur-sm p-5">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg" aria-hidden="true"><Gift size={16} strokeWidth={2} aria-hidden="true" /></span>
            <h3 className="font-display font-bold text-ink-primary">Your referral link</h3>
          </div>
          <p className="text-ink-secondary text-body-sm mb-3">
            Every 3 friends who join with your invite code = 1 free week of Silver.
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <code className="flex-1 min-w-0 bg-surface-base border border-outline-subtle rounded-lg px-3 py-2 text-caption text-ink-primary break-all font-mono">
              {buildReferralLink(myCode)}
            </code>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(buildReferralLink(myCode)).then(() => {
                  setCopied(true); setTimeout(() => setCopied(false), 2000);
                }).catch(() => {});
              }}
              className="motion-press bg-surface-hover border border-outline-subtle hover:border-outline-strong text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-lg transition-colors"
            >
              {copied ? "Copied" : "Copy"}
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
        </section>
      )}

      {/* Account details */}
      <AccountDetails rows={[
        { label: "Name",         value: firstName || "—" },
        { label: "Email",        value: user.email || "—" },
        { label: "Member ID",    value: user.id, mono: true },
        { label: "Plan",         value: hero.displayLabel },
        { label: "Renewal date", value: renewsOn ?? "—" },
        { label: "Payment method", value: isPaid ? "Paystack — via WhatsApp support" : "—" },
        ...(referredBy ? [{ label: "Referred by", value: <span className="font-mono text-ds-accent">{referredBy}</span> }] : []),
        ...(lastSignIn ? [{ label: "Last sign-in", value: lastSignIn.toLocaleString("en-NG") }] : []),
      ]} />

      {/* Sign out */}
      <div className="text-center pt-2">
        <button
          onClick={signOut}
          disabled={signingOut}
          className="motion-press bg-surface-raised border border-outline-strong text-ink-primary hover:border-danger hover:text-danger font-semibold px-6 py-2.5 rounded-xl transition-colors disabled:opacity-50 duration-200"
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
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

function buildToolkit(tier: DashboardTier, email: string): ToolkitItem[] {
  if (tier === "diamond") {
    return [
      { icon: Rocket, title: "Dream Payout Builder", desc: "Build high-value betting strategies. ₦50k–₦1M targets — we back-solve the slip.", status: "available", action: "Launch", href: "/accumulator", premium: true },
      { icon: Phone, title: "Monthly Strategy Call", desc: "Book your exclusive 30-min coaching session with the founder.", status: "available", action: "Book", href: whatsappLink(`Hi BankerAI — Diamond member ${email}. I'd like to book my monthly 1-on-1.`), premium: true },
      { icon: Gift, title: "Monthly Review Credit", desc: "Model hit-rate below benchmark? Claim a credit toward next month's subscription.", status: "claim_now", action: "Claim", href: whatsappLink(`Hi BankerAI — Diamond member ${email}. I'd like to check my monthly review credit.`), premium: true },
      { icon: Brain, title: "VIP AI Coach", desc: "Access your private AI coach with 110 questions per day.", status: "available", action: "Open", href: "/coach", premium: true },
      { icon: Target, title: "40 picks today", desc: "All 40+ markets · booking codes · verified fixtures.", status: "available", action: "Launch", href: "/picks" },
      { icon: ClipboardList, title: "Bet Tracker", desc: "Log real bets, track ROI, Kelly stake.", status: "available", action: "Open", href: "/tracker" },
    ];
  }
  if (tier === "gold") {
    return [
      { icon: Ticket, title: "Accumulator Builder", desc: "Safe / Balanced / Go-big slips with booking codes.", status: "available", action: "Launch", href: "/accumulator" },
      { icon: Target, title: "25 picks today", desc: "All markets · booking codes · odds alerts.", status: "available", action: "Launch", href: "/picks" },
      { icon: Goal, title: "Match Predictor", desc: "Unlimited predictions across every market.", status: "available", action: "Open", href: "/predict" },
      { icon: ClipboardList, title: "Bet Tracker", desc: "Log real bets, track ROI, Kelly stake.", status: "available", action: "Open", href: "/tracker" },
    ];
  }
  if (tier === "silver") {
    return [
      { icon: Target, title: "10 picks today", desc: "All markets unlocked · no ads.", status: "available", action: "Launch", href: "/picks" },
      { icon: Goal, title: "Match Predictor", desc: "Unlimited predictions.", status: "available", action: "Open", href: "/predict" },
      { icon: ClipboardList, title: "Bet Tracker", desc: "Log real bets, track ROI, Kelly stake.", status: "available", action: "Open", href: "/tracker" },
    ];
  }
  return [
    { icon: Target, title: "Today's 3 free picks", desc: "Basic 1X2 predictions.", status: "available", action: "Launch", href: "/picks" },
    { icon: Settings, title: "Preferences", desc: "Set your favourite leagues and risk profile.", status: "available", action: "Open", href: "/settings" },
    { icon: TrendingUp, title: "See paid tiers", desc: "10-40 picks/day · all markets · WhatsApp VIP.", status: "available", action: "Compare", href: "/pricing" },
  ];
}

/* ------------------------------------------------------------------ Upgrade */

function UpgradeCTA({ currentTier }: { currentTier: DashboardTier }) {
  const order: DashboardTier[] = ["waitlist", "free", "silver", "gold", "diamond"];
  const currentIdx = order.indexOf(currentTier);
  const next = currentIdx + 1 < order.length ? order[currentIdx + 1] : "diamond";
  const meta = tierByKey(next === "waitlist" ? "silver" : next);
  if (!meta) return null;
  return (
    <div className="relative overflow-hidden rounded-3xl border-2 border-dashed border-gold/40 bg-gradient-glow p-5 text-center space-y-3">
      <div className="text-2xl"><Gem size={16} strokeWidth={2} aria-hidden="true" /></div>
      <div className="font-display font-bold text-ink-primary text-lg">
        Ready for {meta.label}?
      </div>
      <div className="text-ink-secondary text-body-sm max-w-md mx-auto">
        Unlock {meta.picks_per_day} plus every VIP tool. Cancel anytime.
      </div>
      <Link
        href={`/subscribe/${next}`}
        className="motion-press inline-flex bg-gradient-brand text-white font-semibold px-5 py-3 rounded-xl shadow-glow-brand hover:brightness-110 transition-all"
      >
        Upgrade to {meta.label} · {meta.price_display}
      </Link>
    </div>
  );
}
