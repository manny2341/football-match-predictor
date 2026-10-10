"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import type { Pick } from "@/lib/api";
import { AskCoachButton } from "@/components/AskCoachButton";
import { decisionFromPick, decisionHref } from "@/lib/decision";
import { encodePickToToken, whatsappShareMessage } from "@/lib/shareLink";
import { authHeader } from "@/lib/supabase";

const SAVED_KEY = "bankerai_saved_picks";
const FAV_KEY = "bankerai_fav_picks";

function pickKey(p: Pick): string {
  return `${p.date}|${p.league}|${p.home}|${p.away}|${p.pick_label}`;
}

function readSet(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(key);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
}
function writeSet(key: string, s: Set<string>) {
  try { localStorage.setItem(key, JSON.stringify([...s])); } catch { /* ignore */ }
}

interface Props {
  pick: Pick;
}

export function ActionRow({ pick }: Props) {
  const [saved, setSaved] = useState(false);
  const [fav, setFav] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState(false);

  useEffect(() => {
    const key = pickKey(pick);
    setSaved(readSet(SAVED_KEY).has(key));
    setFav(readSet(FAV_KEY).has(key));
  }, [pick]);

  const toggleSet = (key: string, value: boolean, setter: (v: boolean) => void) => {
    const set = readSet(key);
    const k = pickKey(pick);
    if (value) set.add(k); else set.delete(k);
    writeSet(key, set);
    setter(value);
  };

  const onShare = async () => {
    try {
      setSharing(true);
      setShareError(false);
      const response = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ token: encodePickToToken(pick) }),
      });
      const payload = await response.json() as { path?: unknown };
      if (!response.ok || typeof payload.path !== "string" || !/^\/p\/[A-Za-z0-9_.-]+$/.test(payload.path)) {
        throw new Error("share verification failed");
      }
      const url = `${window.location.origin}${payload.path}`;
      const text = whatsappShareMessage(pick, url);
      if (navigator.share) {
        try {
          await navigator.share({ title: "Verified BankerAI pick", text, url });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      const wa = `https://wa.me/?text=${encodeURIComponent(text)}`;
      window.open(wa, "_blank", "noopener,noreferrer");
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } catch { /* WhatsApp still received the verified URL. */ }
    } catch {
      setShareError(true);
    } finally {
      setSharing(false);
    }
  };

  const btn = "motion-press inline-flex min-h-11 items-center gap-1.5 px-3 rounded-xl border text-caption font-semibold transition-all duration-200";
  const predictorHref = decisionHref("/predict", decisionFromPick(pick));

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Link
        href={predictorHref}
        className={`${btn} border-ng-green/40 bg-ng-green/10 text-ds-accent hover:border-ng-green hover:bg-ng-green/15`}
        aria-label={`Analyse ${pick.home} v ${pick.away} yourself`}
      >
        <Search size={16} aria-hidden="true" />
        <span>Analyse this match yourself</span>
      </Link>

      <button
        onClick={onShare}
        disabled={sharing}
        className={`${btn} bg-surface-hover border-outline-subtle text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary`}
        aria-label="Share prediction"
      >
        <span aria-hidden="true">{copied ? "✓" : sharing ? "…" : "📱"}</span>
        <span>{copied ? "Copied" : sharing ? "Verifying…" : "Share"}</span>
      </button>

      {shareError && (
        <span role="alert" className="basis-full text-ds-xs text-danger">
          This pick could not be verified for sharing. Refresh the slate and try again.
        </span>
      )}

      <AskCoachButton
        variant="compact"
        matchContext={{
          league: pick.league,
          home: pick.home,
          away: pick.away,
          kickoff: pick.date || undefined,
          market: pick.market,
          pickLabel: pick.selection || (pick.pick_team ? `${pick.pick_team} to win` : undefined),
          pickProb: pick.pick_prob,
        }}
      />

      <button
        onClick={() => toggleSet(SAVED_KEY, !saved, setSaved)}
        className={`${btn} ${
          saved
            ? "bg-ng-green/15 border-ng-green/40 text-ds-accent"
            : "bg-surface-hover border-outline-subtle text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
        }`}
        aria-pressed={saved}
        aria-label={saved ? "Unsave pick" : "Save pick"}
      >
        <span aria-hidden="true" className="transition-transform duration-200">{saved ? "🔖" : "📑"}</span>
        <span>{saved ? "Saved" : "Save"}</span>
      </button>

      <button
        onClick={() => toggleSet(FAV_KEY, !fav, setFav)}
        className={`${btn} ${
          fav
            ? "bg-gold/15 border-gold/40 text-ds-warn"
            : "bg-surface-hover border-outline-subtle text-ink-secondary hover:border-gold/40 hover:text-ink-primary"
        }`}
        aria-pressed={fav}
        aria-label={fav ? "Unfavourite pick" : "Favourite pick"}
      >
        <span
          aria-hidden="true"
          className={`transition-transform duration-300 ease-out ${fav ? "scale-110 rotate-6" : "scale-100"}`}
        >
          {fav ? "⭐" : "☆"}
        </span>
        <span>{fav ? "Favourite" : "Favourite"}</span>
      </button>
    </div>
  );
}
