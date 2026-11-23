"use client";

import { HeartHandshake, MessageCircle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";
import { getReferredBy } from "@/lib/referrals";
import { WA_TEMPLATES, whatsappLink } from "@/lib/whatsapp";
import { WhatsAppPreview } from "./WhatsAppPreview";
import { TUCKED_CLASSES, useTuckOnScroll } from "@/lib/useTuckOnScroll";
import { Select } from "./ui/Select";

const STORAGE_KEY = "bankerai_feedback_given";
const DISMISS_KEY = "bankerai_feedback_dismissed_until";
const FORMSPREE_URL = "https://formspree.io/f/mbdnrbjk";

const PAGE_OPTIONS = [
  "Home / landing",
  "Predict a match",
  "My Picks",
  "Accumulator",
  "My Bets tracker",
  "Injuries",
  "Track record",
  "Leaderboard",
  "Settings / preferences",
];

// Leagues we DON'T yet cover — the ones we'd genuinely want signal on for
// whether to prioritise adding. MLS / Turkish / Scottish / Belgian removed
// after they went live in the model; leaving them in was misleading users
// into upvoting leagues that had already shipped.
const LEAGUE_OPTIONS = [
  { key: "NPFL",              label: "🇳🇬 NPFL (Nigerian Premier League)" },
  { key: "UCL",               label: "UEFA Champions League (full)" },
  { key: "UEL",               label: "UEFA Europa League (full)" },
  { key: "AFCON",             label: "AFCON (Africa Cup of Nations)" },
  { key: "CAF_CL",            label: "CAF Champions League" },
  { key: "SAUDI",             label: "🇸🇦 Saudi Pro League" },
  { key: "CHINESE",           label: "🇨🇳 Chinese Super League" },
  { key: "AUSTRALIAN",        label: "🇦🇺 Australian A-League" },
  { key: "GREEK",             label: "🇬🇷 Greek Super League" },
  { key: "WORLD_QUALIFIERS",  label: "World Cup qualifiers" },
];

interface Answers {
  most_time_page: string;
  confused_by: string;
  recommend_score: number | null;
  wanted_leagues: string[];
  wanted_leagues_other: string;
  missing_to_10: string;
  bugs: string;
  email: string;
}

const EMPTY: Answers = {
  most_time_page: "",
  confused_by: "",
  recommend_score: null,
  wanted_leagues: [],
  wanted_leagues_other: "",
  missing_to_10: "",
  bugs: "",
  email: "",
};

export function FeedbackModal() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [fabVisible, setFabVisible] = useState(false);
  // Phones only (TUCKED_CLASSES are max-md): hidden on the first screen,
  // shown on the first scroll up. WhatsApp support stays one tap away in
  // More -> Help on phones, and the button is always shown on desktop.
  const tucked = useTuckOnScroll(120, true);
  const [answers, setAnswers] = useState<Answers>(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let given = false;
    let dismissedUntil = 0;
    try {
      given = localStorage.getItem(STORAGE_KEY) === "1";
      dismissedUntil = Number(localStorage.getItem(DISMISS_KEY) || 0);
    } catch { /* storage blocked — keep the manual feedback trigger usable */ }
    const dismissedActive = Date.now() < dismissedUntil;
    setFabVisible(!given && !dismissedActive);

    // Any component can trigger the modal via window.dispatchEvent(new Event("open-feedback"))
    const openHandler = () => {
      setDone(false);
      setError(null);
      setOpen(true);
    };
    window.addEventListener("open-feedback", openHandler);
    return () => window.removeEventListener("open-feedback", openHandler);
  }, []);

  // Lock body scroll while modal is open
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  function dismiss24h() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now() + 24 * 3600 * 1000)); } catch { /* non-fatal */ }
    setFabVisible(false);
    setOpen(false);
  }

  async function submit() {
    setError(null);
    if (!answers.most_time_page) return setError("Pick which page you spent most time on.");
    if (answers.recommend_score == null) return setError("Give a recommend score 1–10.");
    setSubmitting(true);

    const structured = {
      most_time_page: answers.most_time_page,
      confused_by: answers.confused_by,
      wanted_leagues: answers.wanted_leagues,
      wanted_leagues_other: answers.wanted_leagues_other,
      missing_to_10: answers.missing_to_10,
      bugs: answers.bugs,
      referrer_page: path,
    };

    // Send through both configured channels in parallel. We only show success
    // when at least one remote service confirms the write; localStorage is not
    // a feedback inbox and must never manufacture a success state.
    try {
      const [formResult, apiResult] = await Promise.allSettled([
        fetch(FORMSPREE_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            _subject: `BankerAI feedback · ${answers.recommend_score}/10 · ${answers.most_time_page}`,
            email: answers.email || "anonymous-tester@bankerai.ng",
            page: path,
            recommend_score: answers.recommend_score,
            most_time_page: answers.most_time_page,
            confused_by: answers.confused_by,
            wanted_leagues: answers.wanted_leagues.join(", ") || "—",
            wanted_leagues_other: answers.wanted_leagues_other || "—",
            missing_to_10: answers.missing_to_10 || "—",
            bugs: answers.bugs || "—",
            referred_by: getReferredBy() || "—",
            submitted_at: new Date().toISOString(),
            user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
          }),
        }),
        api.feedback({
          email: answers.email || undefined,
          page: path || "unknown",
          rating: answers.recommend_score,
          comment: JSON.stringify(structured),
        }),
      ]);
      const formSaved = formResult.status === "fulfilled" && formResult.value.ok;
      const apiSaved = apiResult.status === "fulfilled" && apiResult.value?.ok === true;
      if (!formSaved && !apiSaved) throw new Error("Feedback could not be saved. Check your connection and try again.");
      try { localStorage.setItem(STORAGE_KEY, "1"); } catch { /* submission still succeeded */ }
      setDone(true);
      setTimeout(() => {
        setOpen(false);
        setFabVisible(false);
      }, 1800);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send — try again in a sec.");
    } finally {
      setSubmitting(false);
    }
  }

  // Match lists run every row to the right edge, where the button sits: on a
  // phone it covered the row's "›" and its away chance whenever it came back
  // on a scroll up (owner, 23 Nov 2026). On those pages phones reach WhatsApp
  // from More (support block) and Help instead; desktop keeps the button.
  const overMatchList = path === "/" || (path ?? "").startsWith("/predictions");

  return (
    <>
      {/* Floating WhatsApp FAB — compact icon pill, steps aside on phones while scrolling down */}
      {fabVisible && (
        <a
          href={whatsappLink(WA_TEMPLATES.general)}
          target="_blank"
          rel="noopener noreferrer"
          className={`motion-press fixed z-30 right-4 bottom-[86px] md:bottom-6 flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 bg-ds-accent text-ds-accent-fg text-caption font-bold px-3 py-2 rounded-full shadow-lg hover:brightness-110 transition-all animate-slide-up group ${tucked ? TUCKED_CLASSES : ""} ${overMatchList ? "max-md:hidden" : ""}`}
          aria-label="WhatsApp support"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
          </svg>
          <span className="hidden group-hover:inline transition-all">Chat</span>
        </a>
      )}

      {/* Modal */}
      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm grid place-items-end md:place-items-center overflow-y-auto animate-fade-in"
          onClick={() => !submitting && setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !submitting) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-title"
            className="w-full md:max-w-lg bg-surface-raised border border-outline-subtle rounded-t-2xl md:rounded-2xl p-6 space-y-4 animate-slide-up my-0 md:my-8"
            onClick={(e) => e.stopPropagation()}
            style={{ maxHeight: "92vh", overflowY: "auto" }}
          >
            {done ? (
              <div className="text-center py-6 space-y-3">
                <div className="text-5xl"><HeartHandshake size={16} strokeWidth={2} aria-hidden="true" /></div>
                <h2 id="feedback-title" className="font-display text-h2 font-bold text-ink-primary">Feedback saved</h2>
                <div className="text-ink-secondary text-body-sm">
                  You just shaped the product. Thank you.
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-caption text-ds-accent font-bold tracking-widest uppercase"><MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> SHARE YOUR FEEDBACK</div>
                    <h2 className="font-display text-h2 font-bold text-ink-primary mt-1">
                      <span id="feedback-title">Help us make BankerAI better</span>
                    </h2>
                    <p className="text-ink-secondary text-body-sm mt-1">
                      6 quick questions. Honest &gt; polite. Takes ~90 seconds.
                    </p>
                  </div>
                  <button
                    type="button"
                    autoFocus
                    onClick={() => setOpen(false)}
                    className="min-h-11 min-w-11 grid place-items-center rounded-lg text-ink-tertiary hover:text-ink-primary hover:bg-surface-hover text-2xl leading-none -mt-1"
                    aria-label="Close"
                    disabled={submitting}
                  >
                    <X size={16} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>

                <Select
                  label="1. Which page did you spend the most time on?"
                  value={answers.most_time_page}
                  onChange={(value) => setAnswers({ ...answers, most_time_page: value })}
                  placeholder="Pick one"
                  options={PAGE_OPTIONS.map((page) => ({ value: page, label: page }))}
                />

                <FieldWrapper label="2. What was the ONE thing that confused you?" htmlFor="feedback-confused">
                  <textarea
                    id="feedback-confused"
                    value={answers.confused_by}
                    onChange={(e) => setAnswers({ ...answers, confused_by: e.target.value })}
                    placeholder="e.g. I couldn't tell if the odds were fair or the bookmaker's..."
                    rows={2}
                    className="w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green transition-colors resize-none"
                  />
                </FieldWrapper>

                <fieldset className="space-y-2">
                  <legend className="block text-ink-secondary text-caption font-medium">3. Would you recommend this to a friend? (1 = never, 10 = definitely)</legend>
                  <div role="radiogroup" aria-label="Recommendation score" className="grid grid-cols-5 sm:grid-cols-10 gap-1">
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
                      const selected = answers.recommend_score === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setAnswers({ ...answers, recommend_score: n })}
                          className={`min-h-11 rounded-md text-body-sm font-semibold transition-all ${
                            selected
                              ? "bg-gradient-brand text-white shadow-glow-brand"
                              : "bg-surface-base border border-outline-subtle text-ink-secondary hover:border-ng-green"
                          }`}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <fieldset className="space-y-2">
                  <legend className="block text-ink-secondary text-caption font-medium">4. Which leagues should we add next? (pick any)</legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {LEAGUE_OPTIONS.map((l) => {
                      const checked = answers.wanted_leagues.includes(l.key);
                      return (
                        <label
                          key={l.key}
                          className={`flex min-h-11 items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer text-body-sm transition-all ${
                            checked
                              ? "bg-ng-green/10 border-ng-green/60 text-ink-primary"
                              : "bg-surface-base border-outline-subtle text-ink-secondary hover:border-outline-strong"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...answers.wanted_leagues, l.key]
                                : answers.wanted_leagues.filter((x) => x !== l.key);
                              setAnswers({ ...answers, wanted_leagues: next });
                            }}
                            className="accent-ng-green"
                          />
                          <span>{l.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <input
                    aria-label="Other leagues"
                    type="text"
                    value={answers.wanted_leagues_other}
                    onChange={(e) => setAnswers({ ...answers, wanted_leagues_other: e.target.value })}
                    placeholder="Other leagues (comma-separated)…"
                    className="w-full min-h-11 mt-2 bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green transition-colors"
                  />
                </fieldset>

                <FieldWrapper label="5. What's missing that would push it from 7 → 10?" htmlFor="feedback-missing">
                  <textarea
                    id="feedback-missing"
                    value={answers.missing_to_10}
                    onChange={(e) => setAnswers({ ...answers, missing_to_10: e.target.value })}
                    placeholder="e.g. Push notifications when picks drop, more African leagues..."
                    rows={2}
                    className="w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green transition-colors resize-none"
                  />
                </FieldWrapper>

                <FieldWrapper label="6. Any bugs or broken things? (optional)" htmlFor="feedback-bugs">
                  <textarea
                    id="feedback-bugs"
                    value={answers.bugs}
                    onChange={(e) => setAnswers({ ...answers, bugs: e.target.value })}
                    placeholder="Describe what happened, or paste a screenshot link"
                    rows={2}
                    className="w-full bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green transition-colors resize-none"
                  />
                </FieldWrapper>

                <FieldWrapper label="Your email (optional — so I can follow up if I need clarification)" htmlFor="feedback-email">
                  <input
                    id="feedback-email"
                    type="email"
                    value={answers.email}
                    onChange={(e) => setAnswers({ ...answers, email: e.target.value })}
                    placeholder="you@example.com"
                    className="w-full min-h-11 bg-surface-base border border-outline-subtle rounded-lg px-3 py-3 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green transition-colors"
                  />
                </FieldWrapper>

                {error && (
                  <div role="alert" className="text-danger text-body-sm bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
                    {error}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={dismiss24h}
                    disabled={submitting}
                    className="min-h-11 text-ink-tertiary hover:text-ink-secondary text-body-sm underline"
                  >
                    Not now — remind me tomorrow
                  </button>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={submitting}
                    className="min-h-11 bg-gradient-brand text-white font-semibold px-5 py-3 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-60"
                  >
                    {submitting ? "Sending…" : "Send feedback"}
                  </button>
                </div>

                <div className="pt-3 border-t border-outline-subtle space-y-2">
                  <div className="text-caption text-ink-tertiary text-center">Prefer a quick chat?</div>
                  <WhatsAppPreview message={WA_TEMPLATES.feedback} />
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function FieldWrapper({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className="block text-ink-secondary text-caption font-medium">{label}</label>
      {children}
    </div>
  );
}
