"use client";

import Link from "next/link";
import { Bookmark, Check, MoreHorizontal, Plus, Search, Share2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { Pick } from "@/lib/api";
import { AskCoachButton } from "@/components/AskCoachButton";
import { decisionFromPick, decisionHref } from "@/lib/decision";
import { encodePickToToken, whatsappShareMessage } from "@/lib/shareLink";
import { authHeader } from "@/lib/supabase";
import { requestFavouritePickNotificationPrompt } from "@/lib/notificationPrompt";
import { api } from "@/lib/api";
import { useSession } from "@/lib/useSession";
import { savedPickRevision, touchSavedPickRevision } from "@/lib/savedPickRevision";
import { toast } from "@/lib/toast";
import { addToSlip, removeSlipLeg, slipMatchKey, useSlip, type SlipLeg } from "@/lib/predictorSlip";

const SAVED_KEY = "bankerai_saved_picks";

let savedOwner: string | null = null;
let savedRevision = "";
let savedAccountCache = new Map<string, number>();
let savedAccountRequest: Promise<Map<string, number>> | null = null;

function accountSavedPicks(owner: string): Promise<Map<string, number>> {
  const revision = savedPickRevision();
  if (savedOwner !== owner || savedRevision !== revision) {
    savedOwner = owner;
    savedRevision = revision;
    savedAccountCache = new Map();
    savedAccountRequest = null;
  }
  if (!savedAccountRequest) {
    savedAccountRequest = api.savedPicks({ limit: 100 }).then((response) => {
      savedAccountCache = new Map(response.picks.map((item) => [pickKey(item), item.saved_id]));
      return savedAccountCache;
    }).catch((error) => {
      savedAccountRequest = null;
      throw error;
    });
  }
  return savedAccountRequest;
}

function pickKey(p: Pick): string {
  return `${String(p.date || "").slice(0, 10)}|${p.league}|${p.home}|${p.away}|${p.pick_label}`;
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

/** The slip shared with Match Predictor holds one leg per match, so adding a
 *  second pick from the same fixture swaps the first out. */
function slipLegFromPick(pick: Pick): SlipLeg {
  const date = pick.date ? String(pick.date).slice(0, 10) : undefined;
  const leg = { date, league: pick.league, home: pick.home, away: pick.away };
  return {
    ...leg,
    matchKey: slipMatchKey(leg),
    leagueName: pick.league_name || undefined,
    market: pick.market || "Pick",
    selection: pick.selection || pick.pick_label,
    probability: pick.pick_prob,
    fairOdds: pick.fair_odds,
    bookmakerOdds: pick.book_odds && pick.book_odds > 1 ? pick.book_odds : undefined,
  };
}

/** Add-to-slip toggle for one pick. Shared by the full action row and the
 *  compact rows a paid list uses, so both write the same leg. */
export function SlipToggle({ pick, compact = false }: { pick: Pick; compact?: boolean }) {
  const slip = useSlip();
  const slipLeg = slipLegFromPick(pick);
  const inSlip = slip.some((leg) => (
    leg.matchKey === slipLeg.matchKey
    && leg.market === slipLeg.market
    && leg.selection === slipLeg.selection
  ));
  return (
    <button
      type="button"
      onClick={() => (inSlip ? removeSlipLeg(slipLeg.matchKey) : addToSlip(slipLeg))}
      className={`motion-press inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border text-caption font-semibold transition-colors duration-200 min-h-11 px-3 ${inSlip
        ? "border-ds-accent bg-transparent text-ds-accent hover:bg-surface-hover"
        : "border-transparent bg-ds-accent text-ds-accent-fg hover:brightness-110"}`}
      aria-pressed={inSlip}
      aria-label={inSlip
        ? `Remove ${slipLeg.selection} for ${pick.home} v ${pick.away} from your slip`
        : `Add ${slipLeg.selection} for ${pick.home} v ${pick.away} to your slip`}
    >
      {inSlip
        ? <Check size={16} strokeWidth={3} aria-hidden="true" />
        : <Plus size={16} aria-hidden="true" />}
      <span>{inSlip ? "In slip" : compact ? "Add" : "Add to slip"}</span>
    </button>
  );
}

interface Props {
  pick: Pick;
  /** False on a fixture with several predictions: the card shows one
   *  Analyse link for the match instead of one per prediction. */
  showAnalyse?: boolean;
  /** False where the row beside it already has the slip toggle. */
  showSlip?: boolean;
}

export function ActionRow({ pick, showAnalyse = true, showSlip = true }: Props) {
  const { user, loading: sessionLoading } = useSession();
  const [saved, setSaved] = useState(false);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // With neither primary action in this row (a compact row's details, where
  // the slip toggle and Analyse sit beside it) the secondary actions show
  // directly: a lone More button would hide the only things left.
  const inline = !showSlip && !showAnalyse;
  const [moreOpen, setMoreOpen] = useState(inline);
  const moreId = useId();
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState(false);

  useEffect(() => {
    const key = pickKey(pick);
    if (sessionLoading) return;
    if (!user?.email) {
      setSaved(readSet(SAVED_KEY).has(key));
      setSavedId(null);
      return;
    }
    let active = true;
    accountSavedPicks(user.email).then((items) => {
      if (!active) return;
      const id = items.get(key) ?? null;
      setSaved(Boolean(id));
      setSavedId(id);
    }).catch(() => {
      if (active) setSaveError("Could not check your saved picks. Try again.");
    });
    return () => { active = false; };
  }, [pick, sessionLoading, user?.email]);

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

  // Save and Favourite both bookmarked the pick, side by side. Save stays;
  // saving now offers the match reminder that Favourite used to.
  const onSave = async () => {
    setSaveError(null);
    if (!saved) requestFavouritePickNotificationPrompt({ home: pick.home, away: pick.away });
    if (!user?.email) {
      toggleSet(SAVED_KEY, !saved, setSaved);
      return;
    }
    if (saving) return;
    const key = pickKey(pick);
    const removing = saved && savedId != null;
    const removedId = savedId;

    const saveToAccount = async () => {
      const item = await api.savePick(pick);
      savedAccountCache.set(key, item.saved_id);
      savedRevision = touchSavedPickRevision();
      setSaved(true);
      setSavedId(item.saved_id);
    };

    // Optimistic: the bookmark changes on the tap, and flips back with an
    // error if the server refuses. It used to sit unchanged until the round
    // trip finished, which on a slow connection read as a missed tap.
    setSaved(!removing);
    setSaving(true);
    try {
      if (removing && removedId != null) {
        await api.deleteSavedPick(removedId);
        savedAccountCache.delete(key);
        savedRevision = touchSavedPickRevision();
        setSavedId(null);
        toast({
          message: `Removed ${pick.home} v ${pick.away} from saved picks`,
          action: {
            label: "Undo",
            run: () => {
              setSaved(true);
              saveToAccount().catch(() => {
                setSaved(false);
                setSaveError("Could not restore this saved pick.");
              });
            },
          },
        });
      } else {
        await saveToAccount();
      }
    } catch (error) {
      setSaved(removing);
      setSaveError(error instanceof Error ? error.message : "Could not update this saved pick.");
    } finally {
      setSaving(false);
    }
  };

  const btn = "motion-press inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-caption font-semibold transition-colors duration-200";
  const predictorHref = decisionHref("/predict", decisionFromPick(pick));

  const iconBtn = "motion-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors duration-200";

  // Seven equal buttons gave no action priority and doubled each card's
  // height. The two that move a reader forward stay in view, on one row at
  // 390px; Save, Share and the Coach sit behind More, which shows a filled
  // bookmark when the pick is saved so that state is never hidden.
  return (
    <div className="space-y-2 border-t border-outline-subtle pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {showSlip && <SlipToggle pick={pick} />}

        {showAnalyse && (
          <Link
            href={predictorHref}
            className={`${btn} border-outline-strong bg-transparent text-ink-primary hover:border-ng-green/50 hover:bg-surface-hover`}
            aria-label={`Analyse ${pick.home} v ${pick.away} yourself`}
          >
            <Search size={16} aria-hidden="true" />
            <span>Analyse</span>
          </Link>
        )}

        {!inline && <button
          type="button"
          onClick={() => setMoreOpen((open) => !open)}
          className={`${iconBtn} relative ml-auto border-outline-subtle bg-transparent text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary`}
          aria-expanded={moreOpen}
          aria-controls={moreId}
          aria-label={saved ? "More actions: saved, share or ask the Coach" : "More actions: save, share or ask the Coach"}
        >
          <MoreHorizontal size={18} aria-hidden="true" />
          {saved && (
            <Bookmark size={10} fill="currentColor" className="absolute right-1 top-1 text-ds-accent" aria-hidden="true" />
          )}
        </button>}
      </div>

      {saveError && (
        <p role="alert" className="text-ds-xs text-danger">{saveError}</p>
      )}

      {/* Rendered only when open: a `flex` class beats the hidden attribute,
          so the panel showed while the button said it was closed. */}
      {moreOpen && (
      <div id={moreId} className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onSave}
          disabled={sessionLoading}
          aria-busy={saving}
          className={`${btn} ${
            saved
              ? "border-ng-green/40 bg-ng-green/10 text-ds-accent"
              : "border-outline-subtle bg-transparent text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary"
          }`}
          aria-pressed={saved}
          aria-label={saved ? "Remove saved pick" : "Save pick"}
        >
          <Bookmark size={15} fill={saved ? "currentColor" : "none"} aria-hidden="true" />
          <span>{saved ? "Saved" : "Save"}</span>
        </button>

        <button
          type="button"
          onClick={onShare}
          disabled={sharing}
          className={`${btn} border-outline-subtle bg-transparent text-ink-secondary hover:border-ng-green/40 hover:text-ink-primary`}
          aria-label="Share prediction"
        >
          {copied || sharing ? <span aria-hidden="true">{copied ? "✓" : "…"}</span> : <Share2 size={15} aria-hidden="true" />}
          <span>{copied ? "Copied" : sharing ? "Verifying…" : "Share"}</span>
        </button>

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
      </div>
      )}

      {shareError && (
        <p role="alert" className="text-ds-xs text-danger">
          This pick could not be verified for sharing. Refresh the slate and try again.
        </p>
      )}
    </div>
  );
}
