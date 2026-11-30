"use client";

import { Bell, Mail, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Switch } from "@/components/ui";
import { api, type NotificationPreferences } from "@/lib/api";
import { useSession } from "@/lib/useSession";
import { whatsappLink, WA_TEMPLATES } from "@/lib/whatsapp";
import { markOnboardingStep } from "@/lib/onboarding";

const EMPTY: NotificationPreferences = {
  weekly_recap_enabled: false,
  match_ready_enabled: false,
  picks_alert_enabled: false,
  picks_alert_available: false,
  weekly_review_enabled: false,
  weekly_review_available: false,
  result_emails_enabled: false,
  updated_at: null,
};

export default function NotificationsPage() {
  const { user, loading: sessionLoading } = useSession();
  const [settings, setSettings] = useState<NotificationPreferences>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (sessionLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    setError("");
    api.notificationPreferences()
      .then((value) => { if (!cancelled) setSettings(value); })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
          setError("Your email preferences could not be loaded. Nothing was changed.");
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [retry, sessionLoading, user]);

  const change = (
    key: "weekly_recap_enabled" | "match_ready_enabled" | "picks_alert_enabled" | "weekly_review_enabled"
      | "result_emails_enabled",
    value: boolean,
  ) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setSaved(false);
    setError("");
  };

  const save = async () => {
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const next = await api.saveNotificationPreferences({
        weekly_recap_enabled: settings.weekly_recap_enabled,
        match_ready_enabled: settings.match_ready_enabled,
        result_emails_enabled: Boolean(settings.result_emails_enabled),
        // Sent only where the server offers it; otherwise left unchanged.
        ...(settings.picks_alert_available
          ? { picks_alert_enabled: Boolean(settings.picks_alert_enabled) }
          : {}),
        ...(settings.weekly_review_available
          ? { weekly_review_enabled: Boolean(settings.weekly_review_enabled) }
          : {}),
      });
      setSettings(next);
      if (
        next.weekly_recap_enabled
        || next.match_ready_enabled
        || next.picks_alert_enabled
        || next.weekly_review_enabled
        || next.result_emails_enabled
      ) {
        markOnboardingStep("notifications");
      }
      setSaved(true);
    } catch {
      setError("Your choices were not saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-4 py-8">
      <header>
        <h1 className="flex items-center gap-2 font-display text-3xl font-extrabold text-ink-primary">
          <Bell size={26} strokeWidth={2} aria-hidden="true" /> Notifications
        </h1>
        <p className="mt-2 max-w-2xl text-body-sm leading-relaxed text-ink-secondary">
          Turn on only the optional emails you want: your early pick alert, your weekly review,
          a favourite upcoming match or a weekly recap of the settled public record. Payment and account-security messages are
          separate and cannot be disabled here.
        </p>
      </header>

      {!sessionLoading && !user ? (
        <section className="rounded-2xl border border-ds-border bg-ds-raised p-5">
          <h2 className="font-display text-ds-lg font-bold text-ds-fg">Sign in to choose</h2>
          <p className="mt-2 text-ds-sm leading-relaxed text-ds-muted">These choices belong to your account so they work across devices.</p>
          <Link href="/login?next=/notifications" className="mt-4 inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-4 text-ds-sm font-semibold text-ds-accent-fg">Sign in</Link>
        </section>
      ) : (
        <section aria-labelledby="email-reminders" className="rounded-2xl border border-ds-border bg-ds-raised p-5">
          <div className="flex items-start gap-4">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-ds-border bg-ds-inset"><Mail size={20} strokeWidth={2} aria-hidden="true" /></div>
            <div className="min-w-0 flex-1">
              <h2 id="email-reminders" className="font-display text-ds-lg font-bold text-ds-fg">Email reminders</h2>
              <p className="mt-1 text-ds-sm leading-relaxed text-ds-muted">Each one is off until you switch it on. After you save, BankerAI sends a confirmation email so you can verify delivery.</p>
            </div>
          </div>

          {loading || sessionLoading ? (
            <div className="mt-5 space-y-3" aria-busy="true" aria-label="Loading email preferences">
              <div className="h-20 animate-pulse rounded-ds-md bg-ds-inset" />
              <div className="h-20 animate-pulse rounded-ds-md bg-ds-inset" />
              <div className="h-20 animate-pulse rounded-ds-md bg-ds-inset" />
              <div className="h-20 animate-pulse rounded-ds-md bg-ds-inset" />
            </div>
          ) : loadFailed ? (
            <div className="mt-5 rounded-ds-md border border-ds-loss/40 bg-ds-loss/10 p-4" role="alert">
              <p className="text-ds-sm text-ds-fg">{error}</p>
              <Button className="mt-3" onClick={() => setRetry((value) => value + 1)}>Try again</Button>
            </div>
          ) : (
            <div className="mt-5 divide-y divide-ds-border border-y border-ds-border">
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <h3 className="text-ds-sm font-semibold text-ds-fg">Early pick alert</h3>
                  <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
                    Around 06:30 Lagos time, the first five picks on your list, with your saved
                    preferences applied. Every one is on the record before kickoff.
                  </p>
                  {!settings.picks_alert_available && (
                    <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
                      Comes with Gold and Diamond. <Link href="/pricing" className="font-semibold text-ds-accent underline underline-offset-2">See plans</Link>
                    </p>
                  )}
                </div>
                <Switch
                  aria-label="Early pick alert email"
                  checked={Boolean(settings.picks_alert_available && settings.picks_alert_enabled)}
                  disabled={!settings.picks_alert_available}
                  onCheckedChange={(value) => change("picks_alert_enabled", value)}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <h3 className="text-ds-sm font-semibold text-ds-fg">Your weekly review</h3>
                  <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
                    Monday morning: the picks you saved and the bets you logged last week, graded,
                    with what you staked and got back. Skipped in a week where nothing of yours settled.
                  </p>
                  {!settings.weekly_review_available && (
                    <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
                      Comes with Silver, Gold and Diamond. <Link href="/pricing" className="font-semibold text-ds-accent underline underline-offset-2">See plans</Link>
                    </p>
                  )}
                </div>
                <Switch
                  aria-label="Weekly review email"
                  checked={Boolean(settings.weekly_review_available && settings.weekly_review_enabled)}
                  disabled={!settings.weekly_review_available}
                  onCheckedChange={(value) => change("weekly_review_enabled", value)}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-4">
                <div>
                  <h3 className="text-ds-sm font-semibold text-ds-fg">Results of matches you check</h3>
                  <p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">
                    The morning after each league match you check on Match Predictor: the score beside the
                    model&apos;s chances when you checked. Without this, you can still press &ldquo;Email me
                    the result&rdquo; on a single match.
                  </p>
                </div>
                <Switch
                  aria-label="Results of matches you check email"
                  checked={Boolean(settings.result_emails_enabled)}
                  onCheckedChange={(value) => change("result_emails_enabled", value)}
                />
              </div>
              <div className="flex items-center justify-between gap-4 py-4">
                <div><h3 className="text-ds-sm font-semibold text-ds-fg">Weekly settled-record recap</h3><p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">Sent on Mondays with wins and losses from the graded public ledger—never ROI or an unreconstructible claim.</p></div>
                <Switch aria-label="Weekly settled-record recap email" checked={settings.weekly_recap_enabled} onCheckedChange={(value) => change("weekly_recap_enabled", value)} />
              </div>
              <div className="flex items-center justify-between gap-4 py-4">
                <div><h3 className="text-ds-sm font-semibold text-ds-fg">Favourite match ready</h3><p className="mt-1 text-ds-xs leading-relaxed text-ds-muted">When you save favourite teams, only their accountable fixtures in the next 24 hours are included. Several matches are combined into one email, each linked directly to Match Predictor and sent only once. Without a saved team, the earliest fixture from your <Link href="/settings" className="underline underline-offset-2 hover:text-ds-fg">saved leagues</Link> is used.</p></div>
                <Switch aria-label="Favourite match ready email" checked={settings.match_ready_enabled} onCheckedChange={(value) => change("match_ready_enabled", value)} />
              </div>
            </div>
          )}

          {!loading && !loadFailed && !sessionLoading && user && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button variant="primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save email choices"}</Button>
              {saved && <span role="status" className="text-ds-sm text-ds-accent">{settings.confirmation_sent ? "Choices saved. A confirmation email was sent." : "Choices saved."}</span>}
              {error && <span role="alert" className="text-ds-sm text-ds-loss">{error}</span>}
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="support-channel" className="rounded-2xl border border-ds-accent/35 bg-ds-accent/10 p-5">
        <div className="flex items-start gap-4">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-ds-border bg-ds-raised"><MessageCircle size={20} strokeWidth={2} aria-hidden="true" /></div>
          <div>
            <h2 id="support-channel" className="text-body-sm font-semibold text-ink-primary">WhatsApp support chat</h2>
            <p className="mt-1 text-body-sm leading-relaxed text-ink-secondary">This opens a support message. It does not subscribe you to WhatsApp alerts.</p>
            <a href={whatsappLink(WA_TEMPLATES.general)} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex min-h-11 items-center rounded-ds-md border border-ds-border-strong px-4 text-ds-sm font-semibold text-ds-fg hover:border-ds-accent">Message support</a>
          </div>
        </div>
      </section>

      <p className="rounded-ds-md border border-ds-border bg-ds-raised p-4 text-ds-sm leading-relaxed text-ds-muted">
        These are email notifications. Browser push is not currently available, so BankerAI will
        not ask for browser notification permission or pretend that permission alone can deliver alerts.
      </p>
      <div className="text-center"><Link href="/" className="inline-flex min-h-11 items-center text-caption text-ink-tertiary underline hover:text-ink-primary">← Back to home</Link></div>
    </div>
  );
}
