"use client";

import { useEffect, useState } from "react";
import type { Pick } from "@/lib/api";
import { AskCoachButton } from "@/components/AskCoachButton";
import { shareUrlFor, whatsappShareMessage } from "@/lib/shareLink";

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
    const url = shareUrlFor(pick);
    const text = whatsappShareMessage(pick);
    if (typeof navigator !== "undefined" && navigator.share) {
      try { await navigator.share({ title: "BankerAI Pick", text, url }); return; }
      catch { /* fall through */ }
    }
    const wa = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(wa, "_blank", "noopener,noreferrer");
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  };

  const btn = "inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-caption font-semibold transition-all duration-200 active:scale-[0.95] min-h-[40px]";

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        onClick={onShare}
        className={`${btn} bg-surface-hover border-outline-subtle text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary`}
        aria-label="Share prediction"
      >
        <span aria-hidden="true">{copied ? "✓" : "📱"}</span>
        <span>{copied ? "Copied" : "Share"}</span>
      </button>

      <AskCoachButton
        variant="compact"
        matchContext={{
          league: pick.league,
          home: pick.home,
          away: pick.away,
          market: pick.market,
          pickLabel: pick.selection || (pick.pick_team ? `${pick.pick_team} to win` : undefined),
          pickProb: pick.pick_prob,
        }}
      />

      <button
        onClick={() => toggleSet(SAVED_KEY, !saved, setSaved)}
        className={`${btn} ${
          saved
            ? "bg-ng-green/15 border-ng-green/40 text-ng-green-light"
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
            ? "bg-gold/15 border-gold/40 text-gold"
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
