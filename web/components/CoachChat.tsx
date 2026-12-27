"use client";

/**
 * "Ask the Coach" chat UI. Uses AI SDK v7's useChat hook with a
 * DefaultChatTransport that POSTs to /api/coach. Extra body params
 * (userEmail, matchContext) are threaded through per-request.
 *
 * Two use modes:
 *   1. Standalone — rendered on the /coach page for open-ended questions.
 *   2. Contextual — mounted inside a modal from a pick card; matchContext
 *      is preloaded so the model calls form + h2h tools right away.
 */
import { Bot, Check, ChevronDown, Gem, MessageCircle, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState, useRef, useEffect, useMemo, type FormEvent } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { track } from "@vercel/analytics";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useSession } from "@/lib/useSession";
import Link from "next/link";
import { whatsappLink } from "@/lib/whatsapp";
import { authHeader } from "@/lib/supabase";
import { accountEntitlements } from "@/lib/entitlements";
import { api } from "@/lib/api";

export interface MatchContext {
  league?: string;
  home?: string;
  away?: string;
  kickoff?: string;
  market?: string;
  pickLabel?: string;
  pickProb?: number;
}

interface CoachChatProps {
  /** Optional prefilled match context — makes the first question about a specific game. */
  matchContext?: MatchContext;
  /** Suggested first questions the user can tap. */
  starterPrompts?: string[];
  /** Height class for the messages viewport. Defaults to "h-[500px]". */
  heightClass?: string;
  /** If provided, auto-sends this text as the first user message on mount.
   *  Used for deep-links from the Slip Audit modal. */
  initialMessage?: string;
  /** Account-history identity. Changing it should remount this component. */
  conversationId?: string;
  initialMessages?: UIMessage[];
  onConversationSaved?: () => void;
}

/** Categorized prompt suggestions — surfaces variety without overwhelming.
 *  Each category taps a different tool the model can call, teaching users
 *  what the Coach can actually do. Mixing English + Pidgin examples so
 *  users know they can chat in either. */
const PROMPT_CATEGORIES: { icon: string; title: string; prompts: string[] }[] = [
  {
    icon: "",
    title: "Team form",
    prompts: [
      "How is Arsenal playing lately?",
      "Wetin dey happen with Man City form?",
      "Give me Real Madrid last 5 games",
    ],
  },
  {
    icon: "⚔",
    title: "Head-to-head",
    prompts: [
      "Chelsea vs Arsenal — who owns the H2H?",
      "Barcelona vs Real Madrid last 5 meetings",
      "Man City vs Liverpool — who dey win pass?",
    ],
  },
  {
    icon: "",
    title: "Betting help",
    prompts: [
      "Give me the safest EPL pick this weekend",
      "Abeg, which La Liga match get value?",
      "Should I back the favourite or the draw?",
    ],
  },
  {
    icon: "",
    title: "Slips & plans",
    prompts: [
      "Give me 10 odds for today",
      "Plan a 2 odds rollover for 5 days",
      "What does Over 2.5 and GG mean?",
    ],
  },
];

/** Quick chips that stay visible after the first message — one-tap follow-ups. */
const QUICK_FOLLOWUPS = [
  "Explain more",
  "Show me the H2H",
  "Is there a safer option?",
  "Challenge this prediction",
];

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://bankerai-production.up.railway.app";

function newConversationId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `coach-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

interface CoachQuota {
  tier_label: string;
  coach_today: number;
  coach_daily_limit: number;
}

export function CoachChat({
  matchContext,
  starterPrompts,
  heightClass = "h-[500px]",
  initialMessage,
  conversationId,
  initialMessages,
  onConversationSaved,
}: CoachChatProps) {
  const { user, loading: sessionLoading } = useSession();
  const [input, setInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [answerFeedback, setAnswerFeedback] = useState<Record<string, "helpful" | "not_helpful">>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const autoSentRef = useRef(false);
  const [quota, setQuota] = useState<CoachQuota | null>(null);
  const [generatedConversationId] = useState(newConversationId);
  const [historyState, setHistoryState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const chatId = conversationId || generatedConversationId;

  // Voice input state — recording, transcribing, error surfacing.
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  // v7 pattern: DefaultChatTransport takes a body callback so we can inject
  // the user email + match context on every send.
  const transport = useMemo(() => new DefaultChatTransport({
    api: "/api/coach",
    body: () => ({
      userEmail: user?.email,
      matchContext,
    }),
  }), [matchContext, user?.email]);

  const { messages, sendMessage, status, error } = useChat({
    id: chatId,
    messages: initialMessages,
    transport,
  });

  useEffect(() => {
    if (!user?.email || status !== "ready" || messages.length < 2) return;
    const timer = window.setTimeout(() => {
      const firstUser = messages.find((message) => message.role === "user");
      const text = firstUser?.parts
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join(" ")
        .trim() || `${matchContext?.home || "Coach"} conversation`;
      setHistoryState("saving");
      api.saveCoachConversation(chatId, {
        title: text.slice(0, 120),
        context: matchContext ? { ...matchContext } : {},
        messages,
      }).then(() => {
        setHistoryState("saved");
        onConversationSaved?.();
      }).catch(() => setHistoryState("error"));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [chatId, matchContext, messages, onConversationSaved, status, user?.email]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  // Fetch coach quota so the header can show "N/M questions left today".
  // Re-runs when a message completes so the counter stays honest.
  useEffect(() => {
    if (!user?.email) { setQuota(null); return; }
    const em = user.email;
    if (status === "streaming" || status === "submitted") return;
    authHeader().then((h) => fetch(`${API_BASE}/me?email=${encodeURIComponent(em)}`, { cache: "no-store", headers: h }))
      .then((r) => r.ok ? r.json() : null)
      .then((d) => {
        const entitlements = accountEntitlements(d?.entitlements);
        if (d && entitlements) {
          setQuota({
            tier_label: d.tier_label,
            coach_today: entitlements.coach.used_today,
            coach_daily_limit: entitlements.coach.daily_limit,
          });
        }
      })
      .catch(() => {});
  }, [user?.email, status]);

  // Auto-send the initial message once, once the user is confirmed logged in.
  // Guard with autoSentRef so React StrictMode double-invoke doesn't send twice.
  useEffect(() => {
    if (autoSentRef.current) return;
    if (!initialMessage || !user) return;
    autoSentRef.current = true;
    sendMessage({ text: initialMessage });
  }, [initialMessage, user, sendMessage]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || status === "streaming" || status === "submitted") return;
    setInput("");
    sendMessage({ text });
  }

  function tapPrompt(text: string) {
    if (status === "streaming" || status === "submitted") return;
    setInput("");
    sendMessage({ text });
  }

  async function startRecording() {
    setVoiceError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Voice recording isn't supported on this device.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      // webm/opus is what MediaRecorder produces by default in Chromium/Safari
      // and Whisper accepts it directly — no client-side transcode needed.
      const mr = new MediaRecorder(stream);
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        void transcribeBlob(blob);
      };
      mr.start();
      recorderRef.current = mr;
      setRecording(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setVoiceError(`Mic permission denied: ${msg}`);
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    setRecording(false);
  }

  async function transcribeBlob(blob: Blob) {
    if (blob.size === 0) {
      setVoiceError("Recording was empty — try again.");
      return;
    }
    setTranscribing(true);
    setVoiceError(null);
    try {
      const form = new FormData();
      form.append("audio", blob, "voice.webm");
      if (user?.email) form.append("email", user.email);
      const r = await fetch("/api/transcribe", { method: "POST", body: form });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status === 402) {
          setVoiceError("Voice input is a Silver+ perk. Upgrade to unlock.");
        } else {
          setVoiceError(data?.message || "Couldn't transcribe — try again.");
        }
        return;
      }
      const text = (data?.text || "").trim();
      if (!text) {
        setVoiceError("Didn't catch anything — speak up and try again.");
        return;
      }
      // Auto-send once transcribed. Feels natural — like speaking to Siri.
      sendMessage({ text });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setVoiceError(`Transcribe failed: ${msg}`);
    } finally {
      setTranscribing(false);
    }
  }

  // Clean up any active mic stream on unmount.
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function copyAnswer(message: UIMessage) {
    const text = message.parts
      .filter((p) => p.type === "text")
      .map((p) => (p as { text: string }).text)
      .join("\n");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(
        ` BankerAI Coach says:\n\n${text}\n\n— via bankerai.ng`,
      );
      setCopiedId(message.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch { /* ignore */ }
  }

  // Gate the whole thing behind auth — the /api/coach route also checks,
  // but showing the chat to logged-out users is misleading.
  if (sessionLoading) {
    return (
      <div className="card min-h-[280px] grid place-items-center" role="status" aria-label="Checking your account">
        <div className="text-body-sm text-ink-tertiary">Checking your account…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="card p-8 text-center space-y-3">
        <div className="text-5xl"><Bot size={16} strokeWidth={2} aria-hidden="true" /></div>
        <h2 className="font-display text-h2 font-bold">Log in to Ask the Coach</h2>
        <p className="text-ink-secondary text-body-sm max-w-md mx-auto leading-relaxed">
          The Coach is an AI football pundit that builds slips from your BankerAI picks and reads real form and head-to-head data before answering.
          Silver+ perk — log in first, then subscribe if you&apos;re not on a paid tier.
        </p>
        <Link
          href="/login?next=/coach"
          className="inline-flex min-h-11 items-center bg-gradient-brand text-white font-semibold px-5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all"
        >
          Log in
        </Link>
      </div>
    );
  }

  const isBusy = status === "streaming" || status === "submitted";
  const tierError = error && String(error.message).toLowerCase().includes("tier_required");
  const hasMessages = messages.length > 0;

  return (
    <div className="card p-0 overflow-hidden flex flex-col flex-1 min-h-0">
      {/* Header — shown when we have match context and/or a coach quota to surface */}
      {(matchContext?.home && matchContext?.away) || quota ? (
        <div className="px-4 py-3 bg-gradient-to-r from-gold/10 to-transparent border-b border-outline-subtle">
          <div className="flex items-center gap-3 flex-wrap">
            {matchContext?.home && matchContext?.away ? (
              <>
                <span className="text-caption text-ds-warn font-bold uppercase tracking-widest">📍 Match loaded</span>
                <span className="text-body-sm text-ink-primary font-semibold">
                  {matchContext.home} <span className="text-ink-tertiary">vs</span> {matchContext.away}
                </span>
              </>
            ) : (
              <span className="text-caption text-ds-warn font-bold uppercase tracking-widest"><Bot size={16} strokeWidth={2} aria-hidden="true" /> The Coach</span>
            )}
            {quota && (() => {
              const left = Math.max(0, quota.coach_daily_limit - quota.coach_today);
              const tone = left === 0
                ? "bg-danger/15 border-danger/40 text-danger"
                : left <= 3
                  ? "bg-gold/15 border-gold/40 text-ds-warn"
                  : "bg-ng-green/10 border-ng-green/30 text-ds-accent";
              const label = quota.coach_daily_limit === 0
                ? "Upgrade to unlock"
                : left === 0
                  ? "Daily limit reached"
                  : `${left}/${quota.coach_daily_limit} questions left today`;
              return (
                <span className={`ml-auto text-caption font-semibold px-2.5 py-1 rounded-full border ${tone}`}
                      title={`${quota.tier_label} plan · resets 00:00 UTC`}>
                  {label}
                </span>
              );
            })()}
            {historyState !== "idle" && (
              <span
                role={historyState === "error" ? "alert" : "status"}
                className={`text-caption ${historyState === "error" ? "text-danger" : "text-ink-tertiary"}`}
              >
                {historyState === "saving" ? "Saving conversation…"
                  : historyState === "saved" ? "Saved to your account"
                    : "Conversation could not be saved"}
              </span>
            )}
          </div>
        </div>
      ) : null}

      {/* Message viewport */}
      <div
        ref={scrollRef}
        // overscroll-contain stops a scroll that reaches the end of the
        // answer from chaining to the page behind the modal, which on a phone
        // reads as the dialog refusing to move.
        className={`${heightClass} overflow-y-auto overscroll-contain space-y-4 px-4 py-4 sm:px-5`}
      >
        {!hasMessages && (
          <EmptyState
            matchContext={matchContext}
            starterPrompts={starterPrompts}
            onTap={tapPrompt}
          />
        )}

        {messages.map((m) => (
          <MessageBubble
            key={m.id}
            message={m}
            onCopy={() => copyAnswer(m)}
            copied={copiedId === m.id}
            feedback={answerFeedback[m.id]}
            onFeedback={(feedback) => {
              setAnswerFeedback((current) => ({ ...current, [m.id]: feedback }));
              track("coach_answer_feedback", {
                helpful: feedback === "helpful",
                has_match_context: Boolean(matchContext?.home && matchContext?.away),
              });
            }}
          />
        ))}

        {isBusy && messages.length > 0 && messages[messages.length - 1].role === "user" && (
          <div className="flex gap-2.5 sm:gap-3 animate-slide-up">
            <div className="shrink-0 w-9 h-9 rounded-full bg-gradient-brand grid place-items-center shadow-glow-brand text-white text-base animate-pulse"><Bot size={16} strokeWidth={2} aria-hidden="true" /></div>
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-baseline gap-2">
                <span className="text-caption font-bold text-ink-primary">The Coach</span>
                <span className="text-[10px] text-ink-tertiary uppercase tracking-widest">is thinking…</span>
              </div>
              <div className="bg-gradient-to-br from-surface-base to-surface-hover border border-outline-subtle rounded-2xl rounded-tl-sm px-4 py-3">
                <span className="inline-flex gap-1.5 items-center">
                  <span className="w-2 h-2 bg-ng-green rounded-full animate-bounce" />
                  <span className="w-2 h-2 bg-ng-green rounded-full animate-bounce [animation-delay:150ms]" />
                  <span className="w-2 h-2 bg-ng-green rounded-full animate-bounce [animation-delay:300ms]" />
                </span>
              </div>
            </div>
          </div>
        )}

        {error && !tierError && (
          <div role="alert" className="text-danger text-body-sm bg-danger/10 border border-danger/30 rounded-lg px-3 py-2">
            Couldn&apos;t get an answer: {error.message}
          </div>
        )}

        {tierError && (
          <div className="bg-gradient-to-br from-gold/15 to-gold/5 border border-gold/40 rounded-lg p-4 space-y-2">
            <div className="text-ds-warn font-bold text-body-sm"><Gem size={16} strokeWidth={2} aria-hidden="true" /> The Coach is a Silver+ perk</div>
            <div className="text-ink-secondary text-body-sm">
              Upgrade to unlock 10–110 questions per day, with priority answers on Diamond.
            </div>
            <Link
              href="/pricing"
              className="inline-flex min-h-11 items-center bg-gradient-premium text-surface-base font-bold px-3 rounded-md text-caption hover:brightness-110"
            >
              See plans
            </Link>
          </div>
        )}
      </div>

      {/* Quick follow-ups — only show once the conversation started */}
      {hasMessages && !isBusy && (
        <div className="px-4 pb-2 flex gap-1.5 overflow-x-auto border-t border-outline-subtle pt-3">
          {QUICK_FOLLOWUPS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => tapPrompt(p)}
              className="min-h-11 shrink-0 whitespace-nowrap text-caption bg-surface-base border border-outline-subtle hover:border-ng-green text-ink-secondary hover:text-ink-primary rounded-full px-3 transition-colors"
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {/* Voice status / error strip (only shown when relevant) */}
      {(recording || transcribing || voiceError) && (
        <div className="px-3 sm:px-4 pt-2 text-caption">
          {recording && (
            <div role="status" className="flex items-center gap-2 text-danger">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-danger opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-danger" />
              </span>
              Recording… tap the mic again to stop.
            </div>
          )}
          {transcribing && !recording && (
            <div role="status" className="text-ink-tertiary">Transcribing your voice note…</div>
          )}
          {voiceError && !recording && !transcribing && (
            <div role="alert" className="text-danger">{voiceError}</div>
          )}
        </div>
      )}

      {/* Input */}
      <form onSubmit={handleSubmit} className="flex gap-2 border-t border-outline-subtle p-3 sm:p-4">
        <button
          type="button"
          onClick={recording ? stopRecording : startRecording}
          disabled={isBusy || transcribing}
          aria-label={recording ? "Stop recording" : "Record voice note"}
          title={recording ? "Stop recording" : "Record voice note"}
          className={`shrink-0 w-11 rounded-lg font-semibold transition-all disabled:opacity-50 ${
            recording
              ? "bg-danger text-white shadow-lg shadow-danger/30 hover:brightness-110"
              : "bg-surface-base border border-outline-subtle text-ink-secondary hover:border-ng-green hover:text-ink-primary"
          }`}
        >
          {recording ? "■" : "🎙"}
        </button>
        <input
          aria-label="Message the Coach"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isBusy || recording}
          placeholder={
            recording
              ? "Recording voice note…"
              : matchContext?.home
                ? `Ask about ${matchContext.home} vs ${matchContext.away}…`
                : "Ask about a team, match, or pick…"
          }
          className="flex-1 bg-surface-base border border-outline-subtle rounded-lg px-3 py-2.5 text-body-sm text-ink-primary placeholder-ink-tertiary focus:border-ng-green focus:outline-none transition-colors disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={isBusy || !input.trim()}
          className="bg-gradient-brand text-white font-semibold px-4 py-2.5 rounded-lg shadow-glow-brand hover:brightness-110 transition-all disabled:opacity-50 text-body-sm"
        >
          {isBusy ? "…" : "Ask"}
        </button>
      </form>
    </div>
  );
}

/** Rich empty state: hero copy + categorized starter prompts. Much more
 *  inviting than the previous single row of 3 chips. */
function EmptyState({
  matchContext,
  starterPrompts,
  onTap,
}: {
  matchContext?: MatchContext;
  starterPrompts?: string[];
  onTap: (text: string) => void;
}) {
  // When contextual (opened from a pick), show the caller-provided prompts.
  if (matchContext?.home && starterPrompts?.length) {
    return (
      <div className="text-center py-6 space-y-4">
        <div className="text-5xl"><Bot size={16} strokeWidth={2} aria-hidden="true" /></div>
        <div>
          <div className="font-display font-bold text-body-lg text-ink-primary">Ask about this match</div>
          <div className="text-ink-tertiary text-body-sm mt-1">
            I&apos;ll pull the real form and H2H data before answering.
          </div>
        </div>
        <div className="flex flex-wrap gap-2 justify-center pt-1">
          {starterPrompts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onTap(p)}
              className="min-h-11 text-body-sm bg-surface-base border border-outline-subtle hover:border-ng-green rounded-full px-3 text-ink-secondary hover:text-ink-primary transition-colors"
            >
              {p}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Standalone /coach page: show the categorized menu.
  return (
    <div className="py-4 space-y-5">
      <div className="text-center space-y-2">
        <div className="text-5xl"><Bot size={16} strokeWidth={2} aria-hidden="true" /></div>
        <div className="font-display font-bold text-h2 text-ink-primary">Hey, I&apos;m The Coach</div>
        <div className="text-ink-secondary text-body-sm max-w-md mx-auto leading-relaxed">
          Ask about team form and head-to-head, ask for a slip at the odds you want, or check a
          match from your own ticket. The Coach works from your BankerAI picks and says plainly when
          the evidence is thin or the chance is low.
        </div>
      </div>

      <div className="space-y-4">
        {PROMPT_CATEGORIES.map((cat) => (
          <div key={cat.title}>
            <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold mb-2 flex items-center gap-2">
              <span>{cat.icon}</span> {cat.title}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {cat.prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => onTap(p)}
                  className="min-h-11 text-body-sm bg-surface-base border border-outline-subtle hover:border-ng-green hover:bg-surface-hover rounded-lg px-3 text-ink-secondary hover:text-ink-primary transition-colors text-left"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Renders a single message with all its parts (text + tool invocations).
 *  Assistant messages get proper markdown rendering (headings/bold/lists),
 *  a coach avatar, and hover-revealed action buttons — feels like a real
 *  chat product, not a raw fetch dump. */
function MessageBubble({
  message,
  onCopy,
  copied,
  feedback,
  onFeedback,
}: {
  message: UIMessage;
  onCopy: () => void;
  copied: boolean;
  feedback?: "helpful" | "not_helpful";
  onFeedback: (feedback: "helpful" | "not_helpful") => void;
}) {
  const isUser = message.role === "user";
  const textParts = message.parts.filter((p) => p.type === "text");
  const textLen = textParts.reduce((acc, p) => acc + ((p as { text: string }).text?.length || 0), 0);
  const shareText = textParts.map((p) => (p as { text: string }).text).join("\n");
  const hasEvidence = message.parts.some((part) => part.type.startsWith("tool-"));

  if (isUser) {
    return (
      <div className="flex justify-end animate-slide-up">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 bg-gradient-brand text-white shadow-glow-brand/40">
          {message.parts.map((part, i) => {
            if (part.type === "text") {
              return (
                <div key={i} className="whitespace-pre-wrap text-body-sm leading-relaxed font-medium">
                  {part.text}
                </div>
              );
            }
            return null;
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-2.5 sm:gap-3 animate-slide-up">
      {/* Avatar */}
      <div className="shrink-0 w-9 h-9 rounded-full bg-gradient-brand grid place-items-center shadow-glow-brand text-white text-base"><Bot size={16} strokeWidth={2} aria-hidden="true" /></div>

      <div className="flex-1 min-w-0 space-y-1.5">
        {/* Header row: name + timestamp */}
        <div className="flex items-baseline gap-2">
          <span className="text-caption font-bold text-ink-primary">The Coach</span>
          <span className="text-[10px] text-ink-tertiary uppercase tracking-widest">
            {hasEvidence ? "Evidence checked" : "Football research"}
          </span>
        </div>

        {/* Content card */}
        <div className="bg-gradient-to-br from-surface-base to-surface-hover border border-outline-subtle rounded-2xl rounded-tl-sm px-4 py-3 space-y-2.5 shadow-card">
          {message.parts.map((part, i) => {
            if (part.type === "text") {
              return (
                <div key={i} className="coach-prose text-body-sm text-ink-primary leading-relaxed">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={MARKDOWN_COMPONENTS}
                  >
                    {(part as { text: string }).text}
                  </ReactMarkdown>
                </div>
              );
            }
            if (part.type.startsWith("tool-")) {
              return <ToolCallBadge key={i} part={part} />;
            }
            return null;
          })}
        </div>

        {/* Action row */}
        {textLen > 0 && (
          <div className="flex flex-wrap items-center gap-2 pl-1 pt-0.5">
            <button
              type="button"
              onClick={onCopy}
              className="min-h-11 px-1 text-caption text-ink-tertiary hover:text-ink-primary flex items-center gap-1 transition-colors"
              aria-label="Copy answer"
            >
              {copied ? "Copied" : "Copy"}
            </button>
            <a
              href={whatsappLink(` BankerAI Coach says:\n\n${shareText}\n\n— via bankerai.ng`)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-11 px-1 text-caption text-ink-tertiary hover:text-ds-accent flex items-center gap-1 transition-colors"
            >
              <MessageCircle size={16} strokeWidth={2} aria-hidden="true" /> Share
            </a>
            <span className="ml-auto text-caption text-ink-tertiary">Helpful?</span>
            <button
              type="button"
              onClick={() => onFeedback("helpful")}
              className={`min-h-11 min-w-11 rounded-lg grid place-items-center transition-colors ${
                feedback === "helpful"
                  ? "bg-ng-green/15 text-ng-green"
                  : "text-ink-tertiary hover:bg-surface-hover hover:text-ink-primary"
              }`}
              aria-label="Mark this Coach answer as helpful"
              aria-pressed={feedback === "helpful"}
            >
              <ThumbsUp size={17} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onFeedback("not_helpful")}
              className={`min-h-11 min-w-11 rounded-lg grid place-items-center transition-colors ${
                feedback === "not_helpful"
                  ? "bg-danger/10 text-danger"
                  : "text-ink-tertiary hover:bg-surface-hover hover:text-ink-primary"
              }`}
              aria-label="Mark this Coach answer as not helpful"
              aria-pressed={feedback === "not_helpful"}
            >
              <ThumbsDown size={17} strokeWidth={2} aria-hidden="true" />
            </button>
            {feedback && (
              <span className="basis-full text-caption text-ink-tertiary" role="status">
                Thanks for the feedback.
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Custom markdown renderers — tight typography that plays nice inside the
 *  chat bubble instead of the default browser styles (huge h1s, blue underlined
 *  links, etc.). Keeps the coach's replies scannable. */
const MARKDOWN_COMPONENTS = {
  h1: (props: React.HTMLAttributes<HTMLElement>) => (
    <h3 className="font-display font-bold text-body-lg text-ink-primary mt-1 mb-1.5" {...props} />
  ),
  h2: (props: React.HTMLAttributes<HTMLElement>) => (
    <h3 className="font-display font-bold text-body-lg text-ink-primary mt-1 mb-1.5" {...props} />
  ),
  h3: (props: React.HTMLAttributes<HTMLElement>) => (
    <h4 className="font-display font-bold text-body text-ink-primary mt-1 mb-1" {...props} />
  ),
  p:  (props: React.HTMLAttributes<HTMLElement>) => (
    <p className="text-body-sm text-ink-primary leading-relaxed" {...props} />
  ),
  strong: (props: React.HTMLAttributes<HTMLElement>) => (
    <strong className="font-bold text-ink-primary" {...props} />
  ),
  em: (props: React.HTMLAttributes<HTMLElement>) => (
    <em className="italic text-ink-secondary" {...props} />
  ),
  ul: (props: React.HTMLAttributes<HTMLElement>) => (
    <ul className="list-disc list-outside ml-4 space-y-1 my-1" {...props} />
  ),
  ol: (props: React.HTMLAttributes<HTMLElement>) => (
    <ol className="list-decimal list-outside ml-4 space-y-1 my-1" {...props} />
  ),
  li: (props: React.HTMLAttributes<HTMLElement>) => (
    <li className="text-body-sm text-ink-primary leading-relaxed" {...props} />
  ),
  blockquote: (props: React.HTMLAttributes<HTMLElement>) => (
    <blockquote className="border-l-4 border-ng-green/60 bg-ng-green/5 pl-3 py-1.5 my-1.5 text-body-sm text-ink-secondary italic rounded-r" {...props} />
  ),
  code: (props: React.HTMLAttributes<HTMLElement>) => (
    <code className="font-mono text-caption bg-surface-hover text-ds-accent border border-outline-subtle rounded px-1.5 py-0.5" {...props} />
  ),
  a: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a target="_blank" rel="noopener noreferrer" className="text-ds-accent underline decoration-ng-green/40 underline-offset-2 hover:decoration-ng-green" {...props} />
  ),
  hr: () => <hr className="border-outline-subtle my-2" />,
  table: (props: React.HTMLAttributes<HTMLTableElement>) => (
    <div className="overflow-x-auto my-1.5"><table className="text-caption border-collapse" {...props} /></div>
  ),
  th: (props: React.HTMLAttributes<HTMLTableCellElement>) => (
    <th className="border border-outline-subtle bg-surface-hover px-2 py-1 text-left font-semibold" {...props} />
  ),
  td: (props: React.HTMLAttributes<HTMLTableCellElement>) => (
    <td className="border border-outline-subtle px-2 py-1" {...props} />
  ),
};

/* ---------------------------------------------------------------------------
   Tool-result rendering.

   This used to expand into `JSON.stringify(output)` inside a <pre>. Raw
   backend payloads are not evidence to a user — they're noise that reads as a
   broken screen, and the badge said "Verified" while showing a debug dump.
   These renderers turn the same payloads into sentences, and use ONLY fields
   the endpoints actually return (Phase 0 audit): /team/form gives record,
   goals_for/against, streak, form_string and matches[]; /h2h gives total,
   wins/draws, avg_goals, btts_pct and meetings[]. Nothing here is invented,
   and anything absent is simply not rendered.
--------------------------------------------------------------------------- */

interface FormPayload {
  team?: string;
  last_n?: number;
  record?: { W: number; D: number; L: number };
  goals_for?: number;
  goals_against?: number;
  streak?: string;
  form_string?: string;
  data_through?: string;
  latest_match_date?: string;
  live_refresh_status?: "current" | "partial" | "unavailable" | "unsupported" | "disabled";
  matches?: { date: string; opponent: string; venue: string; score: string; result: string }[];
}

interface H2HPayload {
  home?: string;
  away?: string;
  total?: number;
  home_team_wins?: number;
  away_team_wins?: number;
  draws?: number;
  avg_goals?: number;
  btts_pct?: number;
  data_through?: string;
  latest_meeting_date?: string;
  live_refresh_status?: "current" | "partial" | "unavailable" | "unsupported" | "disabled";
  meetings?: { date: string; home: string; away: string; score: string }[];
}

const RESULT_TONE: Record<string, string> = {
  W: "text-ds-accent",
  D: "text-ink-tertiary",
  L: "text-danger",
};

function FormSummary({ d }: { d: FormPayload }) {
  const r = d.record;
  if (!r) return null;
  const n = d.last_n ?? (r.W + r.D + r.L);
  return (
    <div className="space-y-2">
      <p className="text-body-sm text-ink-primary">
        <b>{d.team}</b> in their last {n}: {r.W}W {r.D}D {r.L}L
        {d.goals_for !== undefined && d.goals_against !== undefined && (
          <> · {d.goals_for} scored, {d.goals_against} conceded</>
        )}
      </p>
      {d.form_string && (
        <div className="flex items-center gap-1" aria-label={`Form, most recent first: ${d.form_string}`}>
          {d.form_string.split("").map((c, i) => (
            <span
              key={i}
              className={`w-5 h-5 grid place-items-center rounded text-[10px] font-bold border border-outline-subtle ${RESULT_TONE[c] ?? "text-ink-secondary"}`}
            >
              {c}
            </span>
          ))}
          {d.streak && <span className="ml-1.5 text-caption text-ink-tertiary">on a {d.streak} run</span>}
        </div>
      )}
      {d.matches?.length ? (
        <ul className="text-caption text-ink-secondary space-y-0.5">
          {d.matches.slice(0, 5).map((m, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className={`w-3 shrink-0 font-bold ${RESULT_TONE[m.result] ?? ""}`}>{m.result}</span>
              <span className="tabular-nums text-ink-tertiary">{m.date}</span>
              <span className="truncate">
                {m.venue === "H" ? "vs" : "away to"} {m.opponent}
              </span>
              <span className="ml-auto tabular-nums">{m.score}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-[10px] uppercase tracking-widest text-ink-tertiary">
        Source: BankerAI team-form record{d.matches?.[0]?.date ? ` · newest listed match ${d.matches[0].date}` : ""}{d.data_through ? ` · league feed through ${d.data_through}` : ""}
      </p>
      {d.live_refresh_status === "unavailable" && (
        <p className="text-caption text-danger">
          Live results update unavailable. This answer uses the stored record through {d.data_through ?? "the last saved date"}.
        </p>
      )}
      {d.live_refresh_status === "partial" && (
        <p className="text-caption text-ds-warn">
          Live results updated only partly. Confirmed league data currently runs through {d.data_through ?? "the last saved date"}.
        </p>
      )}
    </div>
  );
}

function H2HSummary({ d }: { d: H2HPayload }) {
  if (!d.total) {
    return <p className="text-body-sm text-ink-secondary">No previous meetings on record.</p>;
  }
  return (
    <div className="space-y-2">
      <p className="text-body-sm text-ink-primary">
        <b>{d.total}</b> previous meeting{d.total === 1 ? "" : "s"}: {d.home_team_wins} to{" "}
        <b>{d.home}</b>, {d.away_team_wins} to <b>{d.away}</b>, {d.draws} drawn.
      </p>
      <p className="text-caption text-ink-secondary">
        {d.avg_goals !== undefined && <>Averaging {d.avg_goals.toFixed(1)} goals a game</>}
        {d.btts_pct !== undefined && <> · both teams scored in {d.btts_pct.toFixed(0)}%</>}
      </p>
      {d.meetings?.length ? (
        <ul className="text-caption text-ink-secondary space-y-0.5">
          {d.meetings.slice(0, 5).map((m, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="tabular-nums text-ink-tertiary">{m.date}</span>
              <span className="truncate">{m.home} v {m.away}</span>
              <span className="ml-auto tabular-nums">{m.score}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-[10px] uppercase tracking-widest text-ink-tertiary">
        Source: BankerAI H2H record{d.meetings?.[0]?.date ? ` · newest listed meeting ${d.meetings[0].date}` : ""}{d.data_through ? ` · league feed through ${d.data_through}` : ""}
      </p>
      {d.live_refresh_status === "unavailable" && (
        <p className="text-caption text-danger">
          Live results update unavailable. This answer uses the stored record through {d.data_through ?? "the last saved date"}.
        </p>
      )}
      {d.live_refresh_status === "partial" && (
        <p className="text-caption text-ds-warn">
          Live results updated only partly. Confirmed league data currently runs through {d.data_through ?? "the last saved date"}.
        </p>
      )}
    </div>
  );
}

const TOOL_LABELS: Record<string, string> = {
  get_team_form: "team form",
  get_h2h: "head-to-head",
  get_todays_picks: "your picks",
  build_slip: "your picks pool",
  plan_rollover: "rollover maths",
  predict_match: "the match model",
};

interface CoachPickRow {
  match: string; league: string; selection: string; chance_pct: number; fair_odds: number;
}
interface SlipPayload {
  found?: boolean; on_target?: boolean | null; reason?: string;
  slip?: {
    legs: CoachPickRow[]; total_fair_odds: number;
    combined_chance_pct: number; independent_chance_pct: number; one_in: number;
  } | null;
}
interface PicksPayload { day?: string; total_matching?: number; picks?: CoachPickRow[] }
interface RolloverPayload {
  todays_pick?: CoachPickRow | null; reason?: string;
  math?: { days: number; daily_chance_pct: number; all_days_chance_pct: number; one_in: number | null; return_multiplier: number };
  if_every_day_were_a_fair_price?: { days: number; all_days_chance_pct: number; one_in: number | null };
}
interface PredictPayload {
  match?: string;
  chances_pct?: Record<string, number | undefined>;
  most_likely_score?: { home: number; away: number } | null;
}

function PickRows({ rows }: { rows: CoachPickRow[] }) {
  return (
    <ul className="text-caption text-ink-secondary space-y-1">
      {rows.map((row, i) => (
        <li key={i} className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1">
            <span className="text-ink-primary">{row.match}</span> · {row.selection}
            <span className="block text-ink-tertiary">{row.league}</span>
          </span>
          <span className="shrink-0 tabular-nums">{row.chance_pct}% · {row.fair_odds.toFixed(2)}</span>
        </li>
      ))}
    </ul>
  );
}

function SlipSummary({ d }: { d: SlipPayload }) {
  if (!d.slip) return <p className="text-caption text-ink-secondary">{d.reason ?? "No slip could be built."}</p>;
  const s = d.slip;
  return (
    <div className="space-y-2">
      <p className="text-body-sm text-ink-primary">
        {s.legs.length} legs · total fair odds <b className="tabular-nums">{s.total_fair_odds.toFixed(2)}</b> ·
        combined chance <b className="tabular-nums">{s.combined_chance_pct}%</b> (about 1 in {s.one_in})
      </p>
      <PickRows rows={s.legs} />
      <p className="text-caption text-ink-tertiary">
        Legs multiplied as if independent: {s.independent_chance_pct}%. Legs from the same league or market are discounted.
        {d.on_target === false && d.reason ? ` ${d.reason}` : ""}
      </p>
    </div>
  );
}

function PicksSummary({ d }: { d: PicksPayload }) {
  if (!d.picks?.length) return <p className="text-caption text-ink-secondary">No picks matched for {d.day ?? "that day"}.</p>;
  return <PickRows rows={d.picks} />;
}

function RolloverSummary({ d }: { d: RolloverPayload }) {
  const m = d.math ?? d.if_every_day_were_a_fair_price;
  return (
    <div className="space-y-2">
      {d.todays_pick ? <PickRows rows={[d.todays_pick]} /> : <p className="text-caption text-ink-secondary">{d.reason}</p>}
      {m && (
        <p className="text-body-sm text-ink-primary">
          All {m.days} days landing: <b className="tabular-nums">{m.all_days_chance_pct}%</b>
          {m.one_in ? ` (about 1 in ${m.one_in})` : ""}. One loss ends the run.
        </p>
      )}
    </div>
  );
}

const PREDICT_ROWS: [string, string][] = [
  ["home_win", "Home win"], ["draw", "Draw"], ["away_win", "Away win"],
  ["btts_yes", "Both teams score"], ["over_2_5", "Over 2.5 goals"], ["under_2_5", "Under 2.5 goals"],
];

function PredictSummary({ d }: { d: PredictPayload }) {
  const c = d.chances_pct ?? {};
  const rows = PREDICT_ROWS.filter(([key]) => typeof c[key] === "number");
  return (
    <div className="space-y-1.5">
      {d.match && <p className="text-body-sm text-ink-primary">{d.match}</p>}
      <ul className="text-caption text-ink-secondary space-y-0.5">
        {rows.map(([key, label]) => (
          <li key={key} className="flex justify-between gap-3"><span>{label}</span><span className="tabular-nums">{c[key]}%</span></li>
        ))}
      </ul>
      {d.most_likely_score && (
        <p className="text-caption text-ink-tertiary">Most likely score {d.most_likely_score.home}-{d.most_likely_score.away}</p>
      )}
    </div>
  );
}

/** Expandable badge for a tool invocation. Expands into a readable summary of
 *  what the model actually looked up — never the raw payload. */
function ToolCallBadge({ part }: { part: unknown }) {
  const [open, setOpen] = useState(false);
  const p = part as { type: string; input?: unknown; output?: unknown };
  const toolName = p.type.replace(/^tool-/, "");
  const hasData = p.output !== undefined && p.output !== null;

  const friendly = TOOL_LABELS[toolName] ?? toolName;
  const output = p.output as { error?: unknown } | undefined;

  // Only claim "checked" for payloads we can actually render. An unknown tool
  // shape or an error result collapses to the label alone rather than
  // falling back to a dump.
  const renderable =
    hasData && !output?.error && toolName in TOOL_LABELS;

  return (
    <div className="inline-flex flex-col max-w-full w-full">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!renderable}
        aria-expanded={renderable ? open : undefined}
        className="self-start text-caption text-ds-accent bg-ng-green/10 border border-ng-green/30 rounded-full px-2.5 py-1 inline-flex items-center gap-1.5 hover:bg-ng-green/15 hover:border-ng-green/50 transition-colors disabled:opacity-60 min-h-[32px]"
      >
        <Check size={12} strokeWidth={2.5} aria-hidden="true" />
        <span className="font-semibold">Checked {friendly}</span>
        {renderable && (
          <ChevronDown
            size={12}
            aria-hidden="true"
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          />
        )}
      </button>
      {open && renderable && (
        <div className="mt-1.5 rounded-md border border-outline-subtle bg-surface-hover p-3 max-w-full overflow-x-auto">
          {toolName === "get_team_form" ? <FormSummary d={p.output as FormPayload} />
            : toolName === "get_h2h" ? <H2HSummary d={p.output as H2HPayload} />
            : toolName === "build_slip" ? <SlipSummary d={p.output as SlipPayload} />
            : toolName === "get_todays_picks" ? <PicksSummary d={p.output as PicksPayload} />
            : toolName === "plan_rollover" ? <RolloverSummary d={p.output as RolloverPayload} />
            : <PredictSummary d={p.output as PredictPayload} />}
        </div>
      )}
    </div>
  );
}
