"use client";

import { Mail } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { consumeReferralWelcome, getReferredBy } from "@/lib/referrals";
import { CinematicPageShell } from "@/components/CinematicPageShell";

/**
 * Read ?next= without useSearchParams().
 *
 * That hook opts the whole subtree out of prerendering, which is why this page
 * had to be wrapped in Suspense — and the static HTML then contained the word
 * "Loading…" and nothing else. Measured on a throttled Pixel 5: FCP 1216ms
 * (the fallback) but LCP 2608ms (the real content, after hydration), against
 * 944ms for both on the landing page. /login was the worst route on the site
 * at RES 38, and it is the door every new account comes through.
 *
 * The value is only ever needed inside a handler or a client-side redirect, so
 * reading location at the point of use costs nothing and lets the form ship in
 * the HTML.
 */
function nextPathFromUrl(): string {
  if (typeof window === "undefined") return "/account";
  const requested = new URLSearchParams(window.location.search).get("next");
  const referralWelcome = consumeReferralWelcome();
  if (!requested) {
    return referralWelcome ? "/predict?welcome=match-predictor" : "/account";
  }
  if (!requested.startsWith("/") || requested.startsWith("//")) return "/account";
  try {
    const destination = new URL(requested, window.location.origin);
    if (destination.origin !== window.location.origin || destination.pathname === "/login") return "/account";
    return `${destination.pathname}${destination.search}${destination.hash}`;
  } catch {
    return "/account";
  }
}

export default function LoginPage() {
  const router = useRouter();

  const { user, loading: sessionLoading } = useSession();
  const postLoginPath = useRef<string | null>(null);

  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  // Already logged in? Bounce to /account (or a validated internal next
  // path). Navigation during render triggers React warnings and can loop when
  // next points back to /login, so both cases are handled here.
  useEffect(() => {
    if (!sessionLoading && user) {
      postLoginPath.current ??= nextPathFromUrl();
      router.replace(postLoginPath.current);
    }
  }, [sessionLoading, user, router]);

  async function requestCode() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const supabase = getSupabase();
      const referredBy = getReferredBy();
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: {
          data: referredBy ? { referred_by: referredBy } : undefined,
          shouldCreateUser: true,
        },
      });
      if (error) throw error;
      setEmail(normalizedEmail);
      setStep("code");
      setInfo(`We sent a 6-digit code to ${normalizedEmail}. Enter it below to sign in.`);
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    await requestCode();
  }

  async function verifyCode(e: FormEvent) {
    e.preventDefault();
    const token = code.trim();
    // Supabase project is configured to emit 6-digit numeric OTPs.
    if (!/^\d{6}$/.test(token)) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = getSupabase();
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token,
        type: "email",
      });
      if (error) throw error;
      // useSession's onAuthStateChange listener will pick up the new session;
      // the guard at the top of this component then redirects to ?next=.
      setInfo("Signed in — redirecting…");
    } catch (e) {
      setError(friendlyAuthError(e));
    } finally {
      setBusy(false);
    }
  }

  if (!sessionLoading && user) {
    return (
      <CinematicPageShell variant="conversion" maxWidthClassName="max-w-lg">
        <div className="py-10 text-center text-ink-tertiary" role="status">Taking you to your account…</div>
      </CinematicPageShell>
    );
  }

  return (
    <CinematicPageShell variant="conversion" maxWidthClassName="max-w-lg">
      <div className="card p-8 space-y-6">
        <div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">
            {step === "email" ? "Log in or sign up" : "Enter your code"}
          </h1>
          <p className="text-ink-secondary text-body-sm mt-2 leading-relaxed">
            {step === "email"
              ? "We'll email you a 6-digit code. No password to remember. Works in the app or the browser — same code, same email."
              : `Check ${email} for a 6-digit code. Type it below to sign in.`}
          </p>
        </div>

        {step === "email" ? (
          <form onSubmit={sendCode} className="space-y-3">
            <label className="block">
              <span className="text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-1.5 block">
                Email
              </span>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
                autoComplete="email"
                className="min-h-[44px] w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-2.5 text-body text-ink-primary placeholder-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 focus:border-ng-green transition-colors"
              />
            </label>
            <button
              type="submit"
              disabled={busy || !email.trim()}
              className="min-h-[44px] w-full bg-gradient-brand text-white font-semibold py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-50"
            >
              {busy ? "Sending…" : "Email me a 6-digit code"}
            </button>
          </form>
        ) : (
          <form onSubmit={verifyCode} className="space-y-3">
            <div className="bg-surface-base border border-outline-subtle rounded-lg p-4 space-y-2">
              <Mail className="text-ds-accent" size={36} strokeWidth={1.75} aria-hidden="true" />
              <div className="text-ink-primary font-semibold">Code sent</div>
              <div className="text-ink-secondary text-body-sm leading-relaxed">
                Open <span className="text-ink-primary font-semibold">{email}</span>, find the message from BankerAI, and copy the <span className="text-ds-accent font-semibold">6-digit code</span> into the field below.
              </div>
              <div className="text-ink-tertiary text-caption">Can&apos;t find it? Check spam. Code expires in 10 minutes.</div>
            </div>
            <label className="block">
              <span className="text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-1.5 block">
                6-digit code
              </span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                required
                maxLength={6}
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                autoFocus
                className="min-h-[52px] w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-h2 font-display font-bold text-ink-primary placeholder-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 focus:border-ng-green transition-colors text-center tracking-[0.5em] tabular-nums"
              />
            </label>
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="min-h-[44px] w-full bg-gradient-brand text-white font-semibold py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-50"
            >
              {busy ? "Verifying…" : "Verify & sign in"}
            </button>
            <button
              type="button"
              onClick={requestCode}
              disabled={busy}
              className="min-h-[44px] w-full text-ds-accent hover:text-ink-primary text-body-sm underline underline-offset-4 disabled:opacity-50"
            >
              Resend code
            </button>
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setCode("");
                setError(null);
                setInfo(null);
              }}
              disabled={busy}
              className="min-h-[44px] w-full text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
            >
              ← Use a different email
            </button>
          </form>
        )}

        {info && (
          <div className="text-info text-body-sm bg-info/10 border border-info/30 rounded-lg px-3 py-2" role="status">
            {info}
          </div>
        )}
        {error && (
          <div className="text-danger text-body-sm bg-danger/10 border border-danger/30 rounded-lg px-3 py-2" role="alert">
            {error}
          </div>
        )}

        {/* Inline links with vertical padding: the tap target grows without
            the inline-flex 44px boxes that split this sentence across four
            widely spaced lines. */}
        <div className="pt-4 border-t border-outline-subtle text-caption text-ink-tertiary text-center leading-relaxed">
          By continuing you agree to our{" "}
          <Link href="/terms" className="py-3 text-ink-secondary hover:text-ink-primary underline">Terms</Link>{" "}
          and{" "}
          <Link href="/privacy" className="py-3 text-ink-secondary hover:text-ink-primary underline">Privacy Policy</Link>. 18+ · For entertainment only.
        </div>
      </div>
    </CinematicPageShell>
  );
}

/**
 * Turn any thrown auth error into a human-readable string. Supabase
 * sometimes throws AuthError objects whose `.message` is empty or
 * `"{}"` (empty JSON body from the API), which then rendered literally
 * in the error box. This normaliser guarantees we always show something
 * useful, and maps known error codes to friendlier copy.
 */
function friendlyAuthError(e: unknown): string {
  const raw =
    e instanceof Error
      ? e.message
      : typeof e === "string"
        ? e
        : "";
  const cleaned = (raw || "").trim();

  // Also inspect Supabase's `error_code` / `msg` shape if we caught the raw object.
  const anyE = e as { error_code?: string; msg?: string; status?: number } | null;
  const errorCode = (anyE?.error_code || "").toLowerCase();
  const msg = (anyE?.msg || "").toLowerCase();
  const status = anyE?.status;

  if (cleaned.toLowerCase().includes("missing supabase env")) {
    return "Sign-in is temporarily unavailable. Please try again later or contact support.";
  }

  // Supabase's "Error sending confirmation email" (500 unexpected_failure) —
  // almost always means the SMTP provider (Resend) rejected the recipient
  // because our sender domain isn't verified yet.
  if (
    errorCode === "unexpected_failure" ||
    msg.includes("error sending") ||
    (status === 500 && cleaned && cleaned.toLowerCase().includes("email"))
  ) {
    return "We can't email that address right now (email delivery to new addresses is being set up). Please contact us on WhatsApp to sign in — we'll get you access manually.";
  }

  // Empty, object-dump, or non-message → generic fallback
  if (!cleaned || cleaned === "{}" || cleaned === "[object Object]") {
    return "Couldn't send the sign-in code — please try again, or contact us on WhatsApp for help.";
  }

  const lower = cleaned.toLowerCase();

  if (lower.includes("rate limit") || lower.includes("email rate")) {
    return "Too many login emails to this address in the last hour. Wait a few minutes and try again.";
  }
  if (lower.includes("invalid") && lower.includes("email")) {
    return "That email address doesn't look right — double-check the spelling.";
  }
  if (
    lower.includes("network") ||
    lower.includes("fetch") ||
    lower.includes("failed to fetch") ||
    lower === "load failed"
  ) {
    return "Connection dropped mid-request. Check your internet and try again in a few seconds.";
  }
  if ((lower.includes("otp") || lower.includes("token") || lower.includes("code")) && lower.includes("expired")) {
    return "That sign-in code has expired. Request a fresh one.";
  }

  return cleaned;
}
