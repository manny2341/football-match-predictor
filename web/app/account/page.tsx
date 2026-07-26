"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { getMyReferralCode, buildReferralLink, buildWhatsAppShare } from "@/lib/referrals";
import { TIERS, tierByKey, type Tier } from "@/lib/tiers";
import { WA_TEMPLATES, whatsappLink } from "@/lib/whatsapp";
import { WhatsAppPreview } from "@/components/WhatsAppPreview";

interface MeResponse {
  exists: boolean;
  tier: string;
  tier_label?: string;
  tier_expires_at: string | null;
  referral_code: string | null;
}

type DashboardTier = Tier | "waitlist";

/** Per-tier visual + action config. Drives the tier-specific dashboard so
 *  Free/Silver/Gold/Diamond each look and feel different, not just "same
 *  page with a different label". */
const TIER_UI: Record<DashboardTier, {
  emoji: string;
  heroLabel: string;
  heroCopy: string;
  cardBorder: string;
  cardGradient: string;
  badgeClass: string;
  actions: { href: string; icon: string; title: string; desc: string; featured?: boolean }[];
  showUpgrade: boolean;
}> = {
  waitlist: {
    emoji: "🌱",
    heroLabel: "Free · Waitlist",
    heroCopy: "You're on the free plan. 3 picks/day + community WhatsApp. Upgrade any time to unlock the full toolkit.",
    cardBorder: "border-outline-strong",
    cardGradient: "",
    badgeClass: "bg-surface-hover text-ink-secondary border-outline-strong",
    actions: [
      { href: "/picks", icon: "🔥", title: "Today's 3 free picks", desc: "Basic 1X2 predictions" },
      { href: "/#pricing", icon: "⬆️", title: "See paid tiers", desc: "10-25 picks · all markets", featured: true },
      { href: "/settings", icon: "⚙️", title: "Preferences", desc: "Set your favourite leagues" },
    ],
    showUpgrade: true,
  },
  free: {
    emoji: "🌱",
    heroLabel: "Free",
    heroCopy: "3 picks/day + community WhatsApp. Upgrade to unlock more picks and all markets.",
    cardBorder: "border-outline-strong",
    cardGradient: "",
    badgeClass: "bg-surface-hover text-ink-secondary border-outline-strong",
    actions: [
      { href: "/picks", icon: "🔥", title: "Today's 3 free picks", desc: "Basic 1X2 predictions" },
      { href: "/#pricing", icon: "⬆️", title: "See paid tiers", desc: "10-25 picks · all markets", featured: true },
      { href: "/settings", icon: "⚙️", title: "Preferences", desc: "Set your favourite leagues" },
    ],
    showUpgrade: true,
  },
  silver: {
    emoji: "🥈",
    heroLabel: "Silver · Active",
    heroCopy: "10 picks/day · all markets · WhatsApp VIP group · no ads. Ready for Gold's booking codes and accumulator tips?",
    cardBorder: "border-ink-secondary/40",
    cardGradient: "bg-gradient-to-br from-surface-raised via-surface-raised to-surface-hover",
    badgeClass: "bg-ink-secondary/15 text-ink-primary border-ink-secondary/40",
    actions: [
      { href: "/picks", icon: "🔥", title: "10 picks today", desc: "All markets unlocked" },
      { href: "/predict", icon: "🧠", title: "Match predictor", desc: "Unlimited predictions" },
      { href: "/tracker", icon: "📊", title: "My bets", desc: "Track your slips" },
    ],
    showUpgrade: true,
  },
  gold: {
    emoji: "🥇",
    heroLabel: "Gold · Active",
    heroCopy: "25 picks/day · booking codes · accumulator tips · Telegram VIP · odds alerts. Diamond adds the Mega Accumulator + monthly 1-on-1.",
    cardBorder: "border-gold/40",
    cardGradient: "bg-gradient-to-br from-surface-raised via-surface-raised to-gold/5",
    badgeClass: "bg-gold/15 text-gold border-gold/40",
    actions: [
      { href: "/picks", icon: "🔥", title: "25 picks today", desc: "All markets · booking codes" },
      { href: "/accumulator", icon: "🎫", title: "Accumulator builder", desc: "Safe/Balanced/Go-big slips", featured: true },
      { href: "/predict", icon: "🧠", title: "Match predictor", desc: "Unlimited · all markets" },
      { href: "/tracker", icon: "📊", title: "My bets", desc: "Track slip history" },
    ],
    showUpgrade: true,
  },
  diamond: {
    emoji: "💎",
    heroLabel: "Diamond · Active",
    heroCopy: "Full VIP: Dream Payout Builder (₦50k–₦1M targets), monthly 1-on-1 with the founder, and a monthly review credit if model hit-rate falls below benchmark.",
    cardBorder: "border-gold",
    cardGradient: "bg-gradient-glow",
    badgeClass: "bg-gradient-premium text-surface-base border-gold shadow-glow-gold",
    actions: [
      { href: "/accumulator", icon: "💎", title: "Dream Payout Builder", desc: "₦50k–₦1M targets · Diamond only", featured: true },
      { href: "/picks", icon: "🔥", title: "25 picks today", desc: "All markets · full stack" },
      { href: "/predict", icon: "🧠", title: "Match predictor", desc: "Unlimited · all markets" },
      { href: "/tracker", icon: "📊", title: "My bets", desc: "Track slip history" },
    ],
    showUpgrade: false,
  },
};

export default function AccountPage() {
  const router = useRouter();
  const { user, session, loading } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [myCode, setMyCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [me, setMe] = useState<MeResponse | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login?next=/account");
    }
  }, [loading, user, router]);

  useEffect(() => {
    setMyCode(getMyReferralCode());
  }, []);

  useEffect(() => {
    if (!user?.email) return;
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
    fetch(`${apiUrl.replace(/\/$/, "")}/me?email=${encodeURIComponent(user.email)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: MeResponse | null) => { if (d) setMe(d); })
      .catch(() => {});
  }, [user?.email]);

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
      <div className="max-w-3xl mx-auto px-4 py-16 text-center text-ink-tertiary">
        Loading your account…
      </div>
    );
  }

  const created = user.created_at ? new Date(user.created_at) : null;
  const lastSignIn = user.last_sign_in_at ? new Date(user.last_sign_in_at) : null;
  const referredBy = (user.user_metadata?.referred_by as string) || null;

  const tierKey: DashboardTier = (me?.tier as DashboardTier) || "waitlist";
  const ui = TIER_UI[tierKey] ?? TIER_UI.waitlist;
  const tierConfig = tierByKey(tierKey === "waitlist" ? "free" : tierKey);
  const isDiamond = tierKey === "diamond";

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 space-y-8">
      <div>
        <h1 className="font-display text-h1 font-bold">
          {ui.emoji} Your {ui.heroLabel.split(" ")[0]} dashboard
        </h1>
        <p className="text-ink-secondary mt-2">
          Signed in as <span className="font-semibold text-ink-primary">{user.email}</span>.
        </p>
      </div>

      <SubscriptionCard me={me} ui={ui} userEmail={user.email || ""} />

      {/* Tier-specific quick actions — every tier gets a different action grid */}
      <section className="card p-6 space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl font-semibold">
            {isDiamond ? "💎 VIP toolkit" : "Your toolkit"}
          </h2>
          <span className="text-caption text-ink-tertiary">{ui.actions.length} tools unlocked</span>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {ui.actions.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              className={`rounded-lg p-4 border transition-all group ${
                a.featured
                  ? isDiamond
                    ? "bg-gradient-premium border-gold shadow-glow-gold text-surface-base hover:brightness-110"
                    : "bg-gradient-brand border-ng-green shadow-glow-brand text-white hover:brightness-110"
                  : "bg-surface-base border-outline-subtle hover:border-outline-strong"
              }`}
            >
              <div className="text-2xl mb-1">{a.icon}</div>
              <div className={`font-semibold text-body-sm ${a.featured ? "" : "text-ink-primary"}`}>{a.title}</div>
              <div className={`text-caption mt-0.5 ${a.featured ? (isDiamond ? "text-surface-base/80" : "text-white/80") : "text-ink-tertiary"}`}>
                {a.desc}
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* What's included in your plan — reads from tiers.ts so it stays in sync */}
      {tierConfig && (
        <section className={`card p-6 ${ui.cardBorder}`}>
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-xl font-semibold">
              {ui.emoji} What's included in {tierConfig.label}
            </h2>
            <span className="text-caption text-ink-tertiary">{tierConfig.picks_per_day}</span>
          </div>
          <ul className="space-y-2">
            {tierConfig.features.map((f) => (
              <li key={f} className="flex items-start gap-2 text-body-sm text-ink-primary">
                <span className={isDiamond ? "text-gold" : "text-ng-green-light"}>✓</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Diamond-only VIP perks — booking, 1-on-1, refund */}
      {isDiamond && (
        <section className="card p-6 border-2 border-gold/60 bg-gradient-glow">
          <div className="text-caption text-gold uppercase tracking-widest font-bold mb-1">💎 DIAMOND-EXCLUSIVE PERKS</div>
          <h2 className="font-display text-h2 font-bold text-ink-primary mb-4">Claim what's yours</h2>
          <div className="space-y-3">
            <a
              href={whatsappLink(`Hi BankerAI — Diamond member ${user.email} here. I'd like to book my monthly 1-on-1 session.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-3 bg-surface-base border border-gold/40 rounded-lg p-4 hover:border-gold transition-colors"
            >
              <div>
                <div className="text-ink-primary font-semibold">📞 Book your monthly 1-on-1</div>
                <div className="text-caption text-ink-tertiary">30-min strategy call with the founder</div>
              </div>
              <span className="text-gold text-body-sm">→</span>
            </a>
            <a
              href={whatsappLink(`Hi BankerAI — Diamond member ${user.email}. I'd like to check my monthly review credit status.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-3 bg-surface-base border border-gold/40 rounded-lg p-4 hover:border-gold transition-colors"
            >
              <div>
                <div className="text-ink-primary font-semibold">🛡️ Monthly review credit</div>
                <div className="text-caption text-ink-tertiary">Below-benchmark month → credit toward next month&apos;s subscription</div>
              </div>
              <span className="text-gold text-body-sm">→</span>
            </a>
            <Link
              href="/accumulator"
              className="flex items-center justify-between gap-3 bg-surface-base border border-gold/40 rounded-lg p-4 hover:border-gold transition-colors"
            >
              <div>
                <div className="text-ink-primary font-semibold">💎 Dream Payout Builder</div>
                <div className="text-caption text-ink-tertiary">Pick ₦50k–₦1M target · we back-solve the slip</div>
              </div>
              <span className="text-gold text-body-sm">→</span>
            </Link>
          </div>
        </section>
      )}

      {/* Upgrade nudge — hidden on Diamond */}
      {ui.showUpgrade && <UpgradeNudge currentTier={tierKey} />}

      {/* Account details — collapsed by default so the fold above is tier-focused */}
      <details className="card p-6">
        <summary className="cursor-pointer text-body-sm font-semibold text-ink-secondary hover:text-ink-primary">
          Account details
        </summary>
        <div className="mt-4 space-y-3 text-body-sm">
          <div>
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-1">Email</div>
            <div className="text-ink-primary">{user.email}</div>
          </div>
          <div>
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-1">User ID</div>
            <div className="font-mono text-caption text-ink-secondary break-all">{user.id}</div>
          </div>
          {created && (
            <div>
              <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-1">Member since</div>
              <div className="text-ink-primary">{created.toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" })}</div>
            </div>
          )}
          {lastSignIn && (
            <div>
              <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-1">Last sign-in</div>
              <div className="text-ink-primary">{lastSignIn.toLocaleString("en-NG")}</div>
            </div>
          )}
          {referredBy && (
            <div>
              <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-1">Signed up via referral</div>
              <div className="font-mono text-ng-green-light">{referredBy}</div>
            </div>
          )}
        </div>
      </details>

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
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }).catch(() => {});
              }}
              className="bg-surface-base border border-outline-subtle hover:border-outline-strong text-ink-primary text-body-sm font-semibold px-3 py-2 rounded-md transition-colors"
            >
              {copied ? "✓ Copied" : "📋 Copy"}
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

      {/* Support — WhatsApp click-to-chat. Diamond gets a "priority" framing. */}
      <section className={`card p-6 ${isDiamond ? "border-gold/40" : "border-ng-green/40"}`}>
        <h2 className="text-xl font-semibold mb-1">
          {isDiamond ? "🆘 Priority VIP support" : "🆘 Need help?"}
        </h2>
        <p className="text-ink-secondary text-body-sm mb-3">
          {isDiamond
            ? "Diamond members get first response. WhatsApp us and mention your tier — we'll fast-track your reply."
            : "Any issue with login, referral codes, payments, or anything else — WhatsApp us. Faster than email."}
        </p>
        <div className="space-y-2">
          <WhatsAppPreview
            message={`Hi BankerAI — this is ${user.email}${isDiamond ? " (💎 Diamond member)" : ""}. I need help with: `}
            heading={isDiamond ? "💎 Priority chat with BankerAI" : "Chat with BankerAI"}
            subheading="Tap to open WhatsApp"
          />
          <a
            href={whatsappLink(WA_TEMPLATES.code + "\n\nAccount email: " + (user.email || ""))}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-center bg-surface-base border border-outline-strong hover:border-ng-green text-ink-primary font-semibold px-4 py-2.5 rounded-lg text-body-sm"
          >
            🎁 Code not working? Report it →
          </a>
        </div>
      </section>

      <section className="text-center pt-4">
        <button
          onClick={signOut}
          disabled={signingOut}
          className="bg-surface-raised border border-outline-strong text-ink-primary hover:border-danger hover:text-danger font-semibold px-6 py-2.5 rounded-lg transition-colors disabled:opacity-50"
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </section>
    </div>
  );
}

function SubscriptionCard({ me, ui, userEmail }: { me: MeResponse | null; ui: typeof TIER_UI[DashboardTier]; userEmail: string }) {
  const tier = (me?.tier || "waitlist") as DashboardTier;
  const isPaid = tier === "silver" || tier === "gold" || tier === "diamond";
  const [cancelling, setCancelling] = useState(false);
  const [cancelMsg, setCancelMsg] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function cancelSub() {
    if (!me?.tier || !isPaid || !userEmail) return;
    setCancelling(true);
    setCancelMsg(null);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "";
      const r = await fetch(`${apiUrl.replace(/\/$/, "")}/subscribe/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: userEmail }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data?.detail || "cancel failed");
      setCancelMsg(data?.message || "Cancellation submitted.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setCancelMsg(`Couldn't cancel: ${msg}. Contact us on WhatsApp for help.`);
    } finally {
      setCancelling(false);
      setConfirming(false);
    }
  }

  return (
    <section className={`card p-6 border ${ui.cardBorder} ${ui.cardGradient}`}>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <div>
          <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">Current plan</div>
          <div className="font-display text-h1 font-bold text-ink-primary mt-1">
            {ui.emoji} {ui.heroLabel}
          </div>
          {me?.tier_expires_at && isPaid && (
            <div className="text-caption text-ink-tertiary mt-1">
              Renews {new Date(me.tier_expires_at).toLocaleDateString("en-NG")}
            </div>
          )}
          <p className="text-ink-secondary text-body-sm mt-2 max-w-md leading-relaxed">
            {ui.heroCopy}
          </p>
        </div>
        {isPaid && (
          <span className={`text-caption border px-3 py-1 rounded-full font-bold ${ui.badgeClass}`}>
            ACTIVE
          </span>
        )}
      </div>

      {isPaid && (
        <div className="mt-4 pt-4 border-t border-outline-subtle">
          {cancelMsg ? (
            <div className="text-body-sm text-ink-secondary">{cancelMsg}</div>
          ) : confirming ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption text-ink-secondary">Cancel your subscription? You keep access until your renewal date.</span>
              <button
                onClick={cancelSub}
                disabled={cancelling}
                className="text-caption bg-danger text-white font-semibold px-3 py-1.5 rounded-md hover:brightness-110 disabled:opacity-50"
              >
                {cancelling ? "Cancelling…" : "Yes, cancel"}
              </button>
              <button
                onClick={() => setConfirming(false)}
                disabled={cancelling}
                className="text-caption bg-surface-base border border-outline-strong text-ink-primary font-semibold px-3 py-1.5 rounded-md hover:bg-surface-hover"
              >
                Keep it
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirming(true)}
              className="text-caption text-ink-tertiary hover:text-danger underline underline-offset-2"
            >
              Cancel subscription
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Upgrade nudge — shown to Free/Silver/Gold, hidden on Diamond. Highlights
 *  the tier immediately above the current one plus Diamond as the aspirational
 *  option. */
function UpgradeNudge({ currentTier }: { currentTier: DashboardTier }) {
  const order: DashboardTier[] = ["waitlist", "free", "silver", "gold", "diamond"];
  const currentIdx = order.indexOf(currentTier);
  const upgradeKeys = TIERS
    .filter((t) => {
      const idx = order.indexOf(t.key as DashboardTier);
      return t.key !== "free" && idx > currentIdx;
    });

  if (upgradeKeys.length === 0) return null;

  return (
    <section className="card p-6 border-dashed border-outline-strong bg-surface-base/50">
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-1">Upgrade path</div>
      <h2 className="text-xl font-semibold mb-3">Ready for more?</h2>
      <div className={`grid gap-2 ${upgradeKeys.length === 1 ? "sm:grid-cols-1" : upgradeKeys.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
        {upgradeKeys.map((t) => (
          <Link
            key={t.key}
            href={`/subscribe/${t.key}`}
            className={`text-center rounded-lg py-3 px-3 text-body-sm font-semibold transition-all ${
              t.key === "diamond"
                ? "bg-gradient-premium text-surface-base shadow-glow-gold hover:brightness-110"
                : t.featured
                  ? "bg-gradient-brand text-white shadow-glow-brand hover:brightness-110"
                  : "bg-surface-base border border-outline-strong text-ink-primary hover:border-ng-green"
            }`}
          >
            <div className="font-bold">{t.key === "diamond" ? "💎 " : ""}{t.label}</div>
            <div className="text-caption opacity-80 mt-0.5">{t.price_display}</div>
          </Link>
        ))}
      </div>
    </section>
  );
}
