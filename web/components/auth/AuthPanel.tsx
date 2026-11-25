"use client";

import { Eye, EyeOff, Mail } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { consumeReferralWelcome, getReferredBy } from "@/lib/referrals";
import { CinematicPageShell } from "@/components/CinematicPageShell";
import { GOOGLE_BUTTON, SegmentedControl } from "@/components/ui";
import { safeInternalPath } from "@/lib/internalRedirect";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";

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
  return safeInternalPath(requested, window.location.origin);
}

/** Where an emailed link (confirm signup, reset password) lands. */
function callbackUrl(flow: "signup" | "recovery", next: string): string {
  const u = new URL("/auth/callback", window.location.origin);
  u.searchParams.set("flow", flow);
  u.searchParams.set("next", next);
  return u.toString();
}

type Tab = "link" | "password";
type PasswordMode = "login" | "signup" | "forgot";

const TABS = [
  { value: "link" as const, label: "Magic link" },
  { value: "password" as const, label: "Email & password" },
];

/** Supabase's own minimum is 6; 8 is the floor we ask for. */
const MIN_PASSWORD = 8;

/** Messages the auth callback sends back here in ?notice=. */
const NOTICES: Record<string, { tone: "info" | "error"; text: string }> = {
  confirmed: {
    tone: "info",
    text: "Your email is confirmed. Log in with your email and password.",
  },
  reset_failed: {
    tone: "error",
    text: "That reset link only works in the browser you asked for it from. Request a new code below and type it in here instead.",
  },
  link_expired: {
    tone: "error",
    text: "That email link has expired or was already used. Request a new one.",
  },
  google_cancelled: {
    tone: "info",
    text: "Google sign-in was cancelled. Try again, or sign in with your email instead.",
  },
  google_failed: {
    tone: "error",
    text: "Google sign-in didn't finish. Start it again from this browser, or sign in with your email instead.",
  },
};

/** Where Continue with Google comes back to. */
function googleCallbackUrl(next: string): string {
  const u = new URL("/auth/callback", window.location.origin);
  u.searchParams.set("flow", "google");
  u.searchParams.set("next", next);
  return u.toString();
}

/**
 * Google refuses to sign anyone in from an app's built-in browser (its
 * "disallowed_useragent" error), which is where a link tapped inside
 * Instagram, Facebook, TikTok or Snapchat opens. Readers arrive from social
 * links, so say so before they hit Google's error page. X, Telegram and
 * WhatsApp open links in the system browser view, which Google allows.
 */
function inEmbeddedBrowser(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /FBAN|FBAV|FB_IAB|Instagram|musical_ly|BytedanceWebview|TikTok|Snapchat|Line\//i.test(ua)
    || /Android.*; wv\)/.test(ua);
}

/**
 * The sign-in card behind /login and /signup.
 *
 * /login opens on two tabs, Magic link and Email & password. /signup is the
 * door for "Start free": one create-account form, no tabs, with the code
 * option and a link back to /login underneath. A first-time visitor sent to
 * /login met two ways to sign in and had to work out that either one also
 * created the account (owner, 23 Nov 2026).
 */
export function AuthPanel({ entry = "login" }: { entry?: "login" | "signup" }) {
  const signupEntry = entry === "signup";
  const router = useRouter();

  const { user, loading: sessionLoading } = useSession();
  const postLoginPath = useRef<string | null>(null);

  const [tab, setTab] = useState<Tab>(signupEntry ? "password" : "link");
  const [step, setStep] = useState<"email" | "code">("email");
  const [mode, setMode] = useState<PasswordMode>(signupEntry ? "signup" : "login");
  // /signup's "Log in" link carries ?next= on, read after mount like the rest.
  const [loginHref, setLoginHref] = useState("/login");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  // Forgot password: set once the reset email is sent, so the code box shows.
  const [recoverySent, setRecoverySent] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  // Read after mount: the server has no user agent to render from.
  const [embedded, setEmbedded] = useState(false);
  useEffect(() => setEmbedded(inEmbeddedBrowser()), []);

  // Already logged in? Bounce to /account (or a validated internal next
  // path). Navigation during render triggers React warnings and can loop when
  // next points back to /login, so both cases are handled here.
  useEffect(() => {
    if (!sessionLoading && user) {
      postLoginPath.current ??= nextPathFromUrl();
      router.replace(postLoginPath.current);
    }
  }, [sessionLoading, user, router]);

  // ?tab=password and ?notice= come back from /auth/callback. Read after
  // mount so the prerendered HTML (magic-link tab) and hydration agree.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const next = params.get("next");
    if (next) setLoginHref(`/login?next=${encodeURIComponent(next)}`);
    if (params.get("tab") === "password") setTab("password");
    if (params.get("mode") === "forgot") setMode("forgot");
    const notice = NOTICES[params.get("notice") ?? ""];
    if (notice) {
      if (notice.tone === "error") setError(notice.text);
      else setInfo(notice.text);
      if (params.get("notice") === "reset_failed") setMode("forgot");
    }
  }, []);

  function clearMessages() {
    setError(null);
    setInfo(null);
  }

  // A phone keyboard scrolls the form up; switching screens with it open
  // left the new heading above the top of the screen. Bring it back.
  function showTop() {
    if (window.scrollY <= 0) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }

  function switchTab(next: Tab) {
    showTop();
    setTab(next);
    setStep("email");
    setCode("");
    setPassword("");
    clearMessages();
  }

  function switchMode(next: PasswordMode) {
    showTop();
    setMode(next);
    setPassword("");
    setRecoverySent(false);
    setRecoveryCode("");
    clearMessages();
  }

  /**
   * The reset email's 6-digit code. The link in the same email only works in
   * the browser that asked for it (PKCE), and a phone usually opens mail
   * links in the mail app's own browser, where it fails. A typed code
   * works whichever app showed the email. Owner, 23 Nov 2026.
   */
  async function verifyRecoveryCode(e: FormEvent) {
    e.preventDefault();
    const token = recoveryCode.trim();
    if (!/^\d{6}$/.test(token)) {
      setError("Enter the 6-digit code from the email.");
      return;
    }
    setBusy(true);
    setError(null);
    // The signed-in redirect above fires as soon as the session lands; send
    // it to the new-password form, not /account.
    postLoginPath.current = "/reset-password";
    try {
      const { error } = await getSupabase().auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token,
        type: "recovery",
      });
      if (error) throw error;
      setInfo("Code accepted. Taking you to set a new password…");
      router.replace("/reset-password");
    } catch (err) {
      postLoginPath.current = null;
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  async function requestCode() {
    setBusy(true);
    clearMessages();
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

  /**
   * The fallback path, used only when Google's own button script cannot
   * load (GoogleSignInButton). Hands the reader to Google through Supabase's
   * redirect, so Google names supabase.co. It returns through /auth/callback, which
   * exchanges the code and runs the same account bootstrap as the emailed
   * link. Supabase links a Google sign-in to an existing account with the
   * same verified email, so a member who signed up by email keeps their plan.
   * The referral and partner codes are read from this browser by
   * useSession's ensure_user call after the reader lands.
   */
  async function continueWithGoogle() {
    setBusy(true);
    clearMessages();
    try {
      const { error } = await getSupabase().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: googleCallbackUrl(nextPathFromUrl()) },
      });
      if (error) throw error;
      // The browser is leaving for Google: stay busy so it isn't pressed twice.
    } catch (e) {
      setError(friendlyAuthError(e));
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

  async function submitPassword(e: FormEvent) {
    e.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (mode === "signup" && password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for your password.`);
      return;
    }
    setBusy(true);
    clearMessages();
    try {
      const supabase = getSupabase();
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
        if (error) throw error;
        setInfo("Signed in — redirecting…");
      } else if (mode === "signup") {
        const referredBy = getReferredBy();
        const { data, error } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: referredBy ? { referred_by: referredBy } : undefined,
            emailRedirectTo: callbackUrl("signup", nextPathFromUrl()),
          },
        });
        if (error) throw error;
        // Supabase answers an address that already has an account with a
        // user that has no identities, and sends nothing. Say so, or the
        // reader waits for an email that never comes.
        if (data.user && (data.user.identities?.length ?? 0) === 0) {
          setMode("login");
          setPassword("");
          setError(
            "There is already an account for this email. Log in with your password, or if you have only used the magic link, tap \"Forgot password?\" to set one.",
          );
          return;
        }
        setPassword("");
        setInfo(
          `Almost done: we sent a confirmation link to ${normalizedEmail}. Open it to finish creating your account. Can't find it? Check spam.`,
        );
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: callbackUrl("recovery", "/reset-password"),
        });
        if (error) throw error;
        setRecoverySent(true);
        setInfo(
          `If ${normalizedEmail} has an account, we've emailed it a 6-digit code. Enter it below. `
          + `(The link in the same email also works if you open it in this browser.)`,
        );
      }
      setEmail(normalizedEmail);
    } catch (e) {
      setError(friendlyPasswordError(e));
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

  const inputClass =
    "min-h-[44px] w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-body text-ink-primary placeholder-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 focus:border-ng-green transition-colors";
  const primaryButton =
    "min-h-[44px] w-full bg-gradient-brand text-white font-semibold py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-50";
  const linkButton =
    "inline-flex min-h-11 items-center text-ds-accent hover:text-ink-primary text-body-sm underline underline-offset-4 disabled:opacity-50";
  const fieldLabel = "text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-2 block";

  const heading = signupEntry && mode === "signup" && !(tab === "link" && step === "code")
    ? "Create your free account"
    : tab === "link"
      ? step === "email" ? "Log in or sign up" : "Enter your code"
      : mode === "login" ? "Log in" : mode === "signup" ? "Create your account" : "Reset your password";

  const intro = signupEntry && mode === "signup" && tab === "password"
    ? "Free, no card needed. Choose a password and we'll email you a link to confirm your address."
    : signupEntry && tab === "link" && step === "email"
      ? "We'll email you a 6-digit code that creates your account. No password needed."
      : tab === "link"
      ? step === "email"
        ? "We'll email you a 6-digit code. No password to remember. Works in the app or the browser — same code, same email."
        : `Check ${email} for a 6-digit code. Type it below to sign in.`
      : mode === "login"
        ? "Log in with your email and password."
        : mode === "signup"
          ? "Choose a password. We'll email you a link to confirm the address before your first log in."
          : "Enter your email and we'll send you a 6-digit code to set a new password. Signed up with the magic link? Use this to add a password.";

  return (
    <CinematicPageShell variant="conversion" maxWidthClassName="max-w-lg">
      <div className="card p-8 space-y-6">
        {!signupEntry && (
          <SegmentedControl options={TABS} value={tab} onChange={switchTab} label="How to sign in" />
        )}

        <div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">{heading}</h1>
          <p className="text-ink-secondary text-body-sm mt-2 leading-relaxed">{intro}</p>
        </div>

        {!(tab === "link" && step === "code") && !(tab === "password" && mode === "forgot") && (
          <div className="space-y-3">
            {embedded ? (
              <p className="text-body-sm text-ink-secondary bg-surface-base border border-outline-subtle rounded-lg px-3 py-2 leading-relaxed">
                Google sign-in doesn&apos;t work inside this app&apos;s browser. Open bankerai.ng in Chrome or Safari to use it, or sign in with your email below.
              </p>
            ) : (
              <GoogleSignInButton
                onStart={() => {
                  clearMessages();
                  setBusy(true);
                  setInfo("Signing you in with Google…");
                }}
                onError={(e) => {
                  setBusy(false);
                  setInfo(null);
                  setError(friendlyAuthError(e));
                }}
                fallback={(
                  <button
                    type="button"
                    onClick={continueWithGoogle}
                    disabled={busy}
                    className={GOOGLE_BUTTON}
                  >
                    <GoogleMark />
                    {busy ? "Opening Google…" : "Continue with Google"}
                  </button>
                )}
              />
            )}
            {/* Escape hatch: if Google's own button does nothing on this
                browser (popup blocked, cookie settings), the redirect flow
                still signs the reader in. */}
            {!embedded && (
              <p className="text-center text-caption text-ink-tertiary">
                Google button not responding?{" "}
                <button type="button" onClick={continueWithGoogle} disabled={busy} className="py-2 text-ink-secondary underline underline-offset-4 hover:text-ink-primary disabled:opacity-50">
                  Sign in with Google another way
                </button>
              </p>
            )}
            <div className="flex items-center gap-3 text-caption text-ink-tertiary" aria-hidden="true">
              <span className="h-px flex-1 bg-outline-subtle" />
              or use your email
              <span className="h-px flex-1 bg-outline-subtle" />
            </div>
          </div>
        )}

        {tab === "link" && step === "email" && (
          <form onSubmit={sendCode} className="space-y-3">
            <label className="block">
              <span className={fieldLabel}>Email</span>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                className={inputClass}
              />
            </label>
            <button type="submit" disabled={busy || !email.trim()} className={primaryButton}>
              {busy ? "Sending…" : "Email me a 6-digit code"}
            </button>
          </form>
        )}

        {tab === "link" && step === "code" && (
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
              <span className={fieldLabel}>6-digit code</span>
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
            <button type="submit" disabled={busy || code.length !== 6} className={primaryButton}>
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
                clearMessages();
              }}
              disabled={busy}
              className="min-h-[44px] w-full text-ink-tertiary hover:text-ink-primary text-body-sm underline underline-offset-4"
            >
              ← Use a different email
            </button>
          </form>
        )}

        {tab === "password" && (
          <form onSubmit={submitPassword} className="space-y-3">
            <label className="block">
              <span className={fieldLabel}>Email</span>
              <input
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete={mode === "signup" ? "email" : "username"}
                className={inputClass}
              />
            </label>

            {mode !== "forgot" && (
              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className={fieldLabel}>Password</label>
                  {mode === "login" && (
                    <button type="button" onClick={() => switchMode("forgot")} className={`${linkButton} -mt-2 mb-0`}>
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={mode === "signup" ? MIN_PASSWORD : undefined}
                    placeholder={mode === "signup" ? `At least ${MIN_PASSWORD} characters` : "Your password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    className={`${inputClass} pr-12`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-lg text-ink-tertiary hover:text-ink-primary active:bg-ds-hover"
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !email.trim() || (mode !== "forgot" && !password)}
              className={primaryButton}
            >
              {busy
                ? "Please wait…"
                : mode === "login" ? "Log in" : mode === "signup" ? "Create account"
                  : recoverySent ? "Send a new code" : "Email me a reset code"}
            </button>

            <div className="text-center text-body-sm text-ink-secondary">
              {mode === "login" && (
                <>New to BankerAI?{" "}
                  <button type="button" onClick={() => switchMode("signup")} className={linkButton}>Create an account</button>
                </>
              )}
              {mode === "signup" && !signupEntry && (
                <>Already have an account?{" "}
                  <button type="button" onClick={() => switchMode("login")} className={linkButton}>Log in</button>
                </>
              )}
              {mode === "forgot" && (
                <button type="button" onClick={() => switchMode("login")} className={linkButton}>← Back to log in</button>
              )}
            </div>
          </form>
        )}

        {tab === "password" && mode === "forgot" && recoverySent && (
          <form onSubmit={verifyRecoveryCode} className="space-y-3">
            <label className="block">
              <span className={fieldLabel}>6-digit code from the email</span>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                required
                placeholder="123456"
                value={recoveryCode}
                // No maxLength: it truncates a paste such as "123 456" first.
                onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                autoFocus
                className="min-h-[52px] w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-h2 font-display font-bold text-ink-primary placeholder-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 focus:border-ng-green transition-colors text-center tracking-[0.5em] tabular-nums"
              />
            </label>
            <button type="submit" disabled={busy || recoveryCode.length !== 6} className={primaryButton}>
              {busy ? "Checking…" : "Continue"}
            </button>
          </form>
        )}

        {/* /signup's way out: the other way to create the account, and the
            door for members who already have one. */}
        {signupEntry && !(tab === "link" && step === "code") && (tab === "link" || mode === "signup") && (
          <div className="space-y-1 text-center text-body-sm text-ink-secondary">
            {tab === "password" && mode === "signup" && (
              <div>
                Prefer no password?{" "}
                <button type="button" onClick={() => switchTab("link")} className={linkButton}>Email me a code instead</button>
              </div>
            )}
            {tab === "link" && (
              <div>
                <button type="button" onClick={() => { switchTab("password"); setMode("signup"); }} className={linkButton}>
                  Use a password instead
                </button>
              </div>
            )}
            <div>
              Already have an account?{" "}
              <Link href={loginHref} className={linkButton}>Log in</Link>
            </div>
          </div>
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

/** Google's four-colour "G", as its sign-in branding guidelines require. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/**
 * Password-flow errors first, then the shared normaliser. Supabase's "Invalid
 * login credentials" is also what an account created with the magic link gets,
 * because it has no password yet: say that, or the reader assumes a typo.
 */
function friendlyPasswordError(e: unknown): string {
  const raw = (e instanceof Error ? e.message : typeof e === "string" ? e : "").toLowerCase();
  if (raw.includes("invalid login credentials")) {
    return "Wrong email or password. If you have always signed in with the magic link, you don't have a password yet: tap \"Forgot password?\" to set one, or use the Magic link tab.";
  }
  if (raw.includes("email not confirmed")) {
    return "This email isn't confirmed yet. Open the confirmation link we sent when you created the account, or sign in with the Magic link tab instead.";
  }
  if (raw.includes("password") && (raw.includes("weak") || raw.includes("at least") || raw.includes("short"))) {
    return `That password is too weak. Use at least ${MIN_PASSWORD} characters, mixing letters and numbers.`;
  }
  if (raw.includes("pwned") || raw.includes("leaked") || raw.includes("breach")) {
    return "That password has appeared in a known data leak. Choose a different one.";
  }
  if (raw.includes("signups not allowed") || raw.includes("signup is disabled")) {
    return "New accounts can't be created with a password right now. Use the Magic link tab.";
  }
  const shared = friendlyAuthError(e);
  return shared.startsWith("Couldn't send the sign-in code")
    ? "Something went wrong — please try again, or use the Magic link tab."
    : shared;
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
