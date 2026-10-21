"use client";

import Link from "next/link";
import { Bookmark, Plus, Search, Share2, Star } from "lucide-react";
import { useEffect, useState } from "react";
import type { Pick } from "@/lib/api";
import { AskCoachButton } from "@/components/AskCoachButton";
import { decisionFromPick, decisionHref } from "@/lib/decision";
import { encodePickToToken, whatsappShareMessage } from "@/lib/shareLink";
import { authHeader } from "@/lib/supabase";
import { requestFavouritePickNotificationPrompt } from "@/lib/notificationPrompt";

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

  const onFavourite = () => {
    const next = !fav;
    toggleSet(FAV_KEY, next, setFav);
    if (next) {
      requestFavouritePickNotificationPrompt({ home: pick.home, away: pick.away });
    }
  };

  const btn = "motion-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-caption font-semibold transition-colors duration-200";
  const predictorHref = decisionHref("/predict", decisionFromPick(pick));
  const accumulatorHref = decisionHref("/accumulator", decisionFromPick(pick));

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-outline-subtle pt-3">
      <Link
        href={predictorHref}
        className={`${btn} border-outline-strong bg-transparent text-ink-primary hover:border-ng-green/50 hover:bg-surface-hover`}
        aria-label={`Analyse ${pick.home} v ${pick.away} yourself`}
      >
        <Search size={16} aria-hidden="true" />
        <span>Analyse match</span>
      </Link>

      <Link
        href={accumulatorHref}
        className={`${btn} border-transparent bg-ds-accent text-ds-accent-fg hover:brightness-110`}
        aria-label={`Add ${pick.selection || pick.pick_label} for ${pick.home} v ${pick.away} to Accumulator`}
      >
        <Plus size={16} aria-hidden="true" />
        <span>Add to Accumulator</span>
      </Link>

      <button
        onClick={onShare}
        disabled={sharing}
        className={`${btn} border-outline-subtle bg-transparent text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary`}
        aria-label="Share prediction"
      >
        {copied || sharing ? <span aria-hidden="true">{copied ? "✓" : "…"}</span> : <Share2 size={15} aria-hidden="true" />}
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
            ? "border-ng-green/40 bg-ng-green/10 text-ds-accent"
            : "border-outline-subtle bg-transparent text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
        }`}
        aria-pressed={saved}
        aria-label={saved ? "Unsave pick" : "Save pick"}
      >
        <Bookmark size={15} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
        <span>{saved ? "Saved" : "Save"}</span>
      </button>

      <button
        onClick={onFavourite}
        className={`${btn} ${
          fav
            ? "border-gold/40 bg-gold/10 text-ds-warn"
            : "border-outline-subtle bg-transparent text-ink-secondary hover:border-gold/40 hover:text-ink-primary"
        }`}
        aria-pressed={fav}
        aria-label={fav ? "Unfavourite pick" : "Favourite pick"}
      >
        <Star size={15} fill={fav ? "currentColor" : "none"} aria-hidden="true" />
        <span>Favourite</span>
      </button>
    </div>
  );
}
