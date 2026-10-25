"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CornerDownLeft } from "lucide-react";
import { track } from "@vercel/analytics";
import { GUIDE_ROUTES } from "@/lib/guide/content";
import { localCallsToday, noteCall } from "@/lib/guide/state";

/**
 * Free-text questions.
 *
 * The only part of the Guide that costs anything, so it is the only part that
 * loads a network path at all — and it is reached on demand, never on first
 * paint. Non-streaming on purpose: answers are capped at a few sentences, so
 * streaming would add a transport for no perceptible gain.
 */

const SUGGESTIONS = [
  "How do I check a match myself?",
  "How do I read estimated chance and fair odds?",
  "Where can I see every win and loss?",
  "Which plan fits how I use BankerAI?",
];

interface Turn {
  role: "user" | "assistant";
  text: string;
}

export function GuideChat({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [limited, setLimited] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;

    setInput("");
    setTurns((t) => [...t, { role: "user", text: q }]);
    setBusy(true);
    track("guide_question_asked", { length: q.length });
    noteCall();

    try {
      const r = await fetch("/api/guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, history: turns.slice(-4) }),
      });
      const d = await r.json();

      if (r.status === 429) {
        setLimited(true);
        setTurns((t) => [...t, { role: "assistant", text: d.message }]);
      } else if (!r.ok) {
        setTurns((t) => [...t, { role: "assistant", text: d.message || "Something went wrong." }]);
      } else {
        setTurns((t) => [...t, { role: "assistant", text: d.text }]);
      }
    } catch {
      // A failed request must not resolve to an invented answer.
      setTurns((t) => [
        ...t,
        { role: "assistant", text: "I couldn't reach my notes. Try again in a moment." },
      ]);
    } finally {
      setBusy(false);
      requestAnimationFrame(() =>
        listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }),
      );
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    ask(input);
  }

  const nearLimit = localCallsToday() >= 9;

  return (
    <div className="flex flex-col min-h-0">
      <button
        onClick={onBack}
        className="motion-press self-start -ml-1 mb-3 min-h-[44px] px-2 flex items-center gap-1.5 text-ds-xs font-medium text-ds-muted hover:text-ds-fg"
      >
        <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" /> Back to topics
      </button>

      {turns.length === 0 && (
        <>
          {/* An opening that says what this thing is good for and what it is
              not, in that order. "Ask me anything" invites the questions it
              cannot answer — live fixtures and odds — and the first thing a
              new visitor should learn is where those actually live. */}
          <p className="text-ds-sm text-ds-fg leading-relaxed">
            Ask me how to check a match, read a prediction, compare plans, or verify
            BankerAI&apos;s published results.
          </p>
          <p className="mt-2 text-ds-xs text-ds-muted leading-relaxed">
            I can&apos;t see today&apos;s fixtures, odds or results. Those live on the
            Picks page.
          </p>
          <div className="mt-3 grid gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => ask(s)}
                className="motion-press w-full min-h-[44px] px-4 rounded-ds-md text-ds-sm text-left text-ds-fg border border-ds-border-strong hover:bg-ds-hover hover:border-ds-accent transition-colors"
              >
                {s}
              </button>
            ))}
          </div>
        </>
      )}

      <div ref={listRef} className="space-y-3 min-h-0">
        {turns.map((t, i) => (
          <div
            key={i}
            className={
              t.role === "user"
                ? "ml-auto max-w-[85%] rounded-ds-md bg-ds-accent text-ds-accent-fg px-3.5 py-2.5 text-ds-sm"
                : "max-w-[92%] rounded-ds-md bg-ds-hover text-ds-fg px-3.5 py-2.5 text-ds-sm leading-relaxed"
            }
          >
            {t.text}
          </div>
        ))}
        {busy && (
          <div
            className="max-w-[92%] rounded-ds-md bg-ds-hover px-3.5 py-2.5 text-ds-sm text-ds-muted"
            aria-live="polite"
          >
            Checking the handbook…
          </div>
        )}
      </div>

      {/* Answers routinely end with "open Picks" — give that a real control
          rather than making someone hunt for the tab bar. */}
      {turns.length > 0 && !busy && (
        <div className="mt-3 flex flex-wrap gap-2">
          {(["picks", "trackRecord", "plans"] as const).map((k) => (
            <button
              key={k}
              onClick={() => {
                track("guide_navigation_clicked", { to: k, from: "chat" });
                router.push(GUIDE_ROUTES[k]);
              }}
              className="motion-press min-h-[44px] px-3.5 rounded-ds-sm text-ds-xs font-medium text-ds-muted border border-ds-border hover:text-ds-fg hover:border-ds-accent transition-colors"
            >
              {k === "picks" ? "Open Picks" : k === "trackRecord" ? "Track Record" : "Plans"}
            </button>
          ))}
        </div>
      )}

      {!limited && (
        <form onSubmit={onSubmit} className="mt-4 flex items-end gap-2">
          <label htmlFor="guide-input" className="sr-only">
            Ask the BankerAI Guide a question
          </label>
          <input
            id="guide-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={busy}
            maxLength={400}
            placeholder="Ask about BankerAI…"
            className="flex-1 min-h-[44px] px-3.5 rounded-ds-md bg-ds-base border border-ds-border-strong text-ds-sm text-ds-fg placeholder:text-ds-muted focus:border-ds-accent focus:outline-none focus:ring-2 focus:ring-ds-accent/30 transition-colors disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send question"
            className="motion-press shrink-0 w-11 h-11 grid place-items-center rounded-ds-md bg-ds-accent text-ds-accent-fg disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <CornerDownLeft size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </form>
      )}

      {nearLimit && !limited && (
        <p className="mt-2 text-ds-xs text-ds-muted">
          A few questions left today. The handbook has everything I know, without a limit.
        </p>
      )}
    </div>
  );
}
