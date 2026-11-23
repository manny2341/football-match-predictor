"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getSupabase } from "@/lib/supabase";
import { useSession } from "@/lib/useSession";
import { CinematicPageShell } from "@/components/CinematicPageShell";

const MIN_PASSWORD = 8;

/**
 * Where the reset-password email lands, via /auth/callback?flow=recovery,
 * which has already swapped the link for a session. The reader is signed in
 * here; all that is left is choosing the password. Also how an account made
 * with the magic link gets a password for the first time.
 */
export default function ResetPasswordPage() {
  const router = useRouter();
  const { user, loading } = useSession();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error } = await getSupabase().auth.updateUser({ password });
      if (error) throw error;
      setDone(true);
      setTimeout(() => router.replace("/account"), 1500);
    } catch (e) {
      const raw = (e instanceof Error ? e.message : "").toLowerCase();
      setError(
        raw.includes("different from the old")
          ? "That is already your password. Choose a new one."
          : raw.includes("pwned") || raw.includes("leaked")
            ? "That password has appeared in a known data leak. Choose a different one."
            : raw.includes("weak") || raw.includes("at least")
              ? `That password is too weak. Use at least ${MIN_PASSWORD} characters, mixing letters and numbers.`
              : "Couldn't save the password. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    "min-h-[44px] w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 pr-12 text-body text-ink-primary placeholder-ink-tertiary focus:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent/60 focus:border-ng-green transition-colors";
  const fieldLabel = "text-caption text-ink-secondary uppercase tracking-widest font-semibold mb-2 block";

  return (
    <CinematicPageShell variant="conversion" maxWidthClassName="max-w-lg">
      <div className="card p-8 space-y-6">
        <div>
          <h1 className="font-display text-h1 font-bold text-ink-primary">Set a new password</h1>
          {user?.email && (
            <p className="text-ink-secondary text-body-sm mt-2 leading-relaxed">
              For <span className="text-ink-primary font-semibold">{user.email}</span>. You&apos;ll use it with your email on the Email &amp; password tab.
            </p>
          )}
        </div>

        {loading ? (
          <div className="py-6 text-center text-ink-tertiary" role="status">Checking your link…</div>
        ) : !user ? (
          <div className="space-y-3" role="alert">
            <p className="text-body-sm text-ink-secondary leading-relaxed">
              This reset link has expired, was already used, or was opened in a different browser from
              the one that asked for it.
            </p>
            <Link
              href="/login?tab=password"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-gradient-brand font-semibold text-white"
            >
              Request a new link
            </Link>
          </div>
        ) : done ? (
          <div className="text-info text-body-sm bg-info/10 border border-info/30 rounded-lg px-3 py-2" role="status">
            Password saved. Taking you to your account…
          </div>
        ) : (
          <form onSubmit={save} className="space-y-3">
            <label className="block">
              <span className={fieldLabel}>New password</span>
              <div className="relative">
                <input
                  type={show ? "text" : "password"}
                  required
                  minLength={MIN_PASSWORD}
                  placeholder={`At least ${MIN_PASSWORD} characters`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? "Hide password" : "Show password"}
                  aria-pressed={show}
                  className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-lg text-ink-tertiary hover:text-ink-primary active:bg-ds-hover"
                >
                  {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </label>
            <label className="block">
              <span className={fieldLabel}>Type it again</span>
              <input
                type={show ? "text" : "password"}
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                className={inputClass}
              />
            </label>
            <button
              type="submit"
              disabled={busy || !password || !confirm}
              className="min-h-[44px] w-full bg-gradient-brand text-white font-semibold py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save password"}
            </button>
            {error && (
              <div className="text-danger text-body-sm bg-danger/10 border border-danger/30 rounded-lg px-3 py-2" role="alert">
                {error}
              </div>
            )}
          </form>
        )}
      </div>
    </CinematicPageShell>
  );
}
