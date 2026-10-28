"use client";

import { Bookmark, CalendarClock, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, type SavedPick } from "@/lib/api";
import { useSession } from "@/lib/useSession";
import { Pagination } from "@/components/ui/Pagination";
import { touchSavedPickRevision } from "@/lib/savedPickRevision";

const PAGE_SIZE = 20;

function dateLabel(value: string | null): string {
  if (!value) return "Kickoff time unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short", day: "numeric", month: "short", year: "numeric",
    hour: value.includes("T") ? "2-digit" : undefined,
    minute: value.includes("T") ? "2-digit" : undefined,
    timeZoneName: value.includes("T") ? "short" : undefined,
  }).format(date);
}

function statusLabel(pick: SavedPick): string {
  if (pick.status === "won") return "Won";
  if (pick.status === "lost") return "Lost";
  if (pick.status === "void") return "Void";
  return "Pending";
}

export default function SavedPicksPage() {
  const { user, loading: sessionLoading } = useSession();
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<SavedPick[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setState("loading");
    setError(null);
    try {
      const response = await api.savedPicks({
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      setItems(response.picks);
      setTotal(response.total);
      setState("ready");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your saved picks.");
      setState("error");
    }
  }, [page, user]);

  useEffect(() => { void load(); }, [load]);

  if (sessionLoading) {
    return <main className="mx-auto max-w-5xl px-4 py-12 text-ink-secondary">Loading your account…</main>;
  }

  if (!user) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <Bookmark className="mx-auto text-ds-accent" size={32} aria-hidden="true" />
        <h1 className="mt-4 font-display text-h1 font-bold text-ink-primary">Saved Picks</h1>
        <p className="mx-auto mt-3 max-w-xl text-body text-ink-secondary">
          Log in to keep your saved AI picks private and available on every device.
        </p>
        <Link href="/login?next=/saved-picks" className="mt-6 inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-5 font-semibold text-ds-accent-fg">
          Log in
        </Link>
      </main>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-4 border-b border-outline-subtle pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-caption font-semibold uppercase tracking-widest text-ds-accent">Your account</p>
          <h1 className="mt-2 font-display text-h1 font-bold text-ink-primary">Saved Picks</h1>
          <p className="mt-2 max-w-2xl text-body-sm text-ink-secondary">
            Picks you bookmarked from BankerAI’s published slate. Results update here after the real match is graded.
          </p>
        </div>
        <Link href="/picks" className="inline-flex min-h-11 items-center justify-center rounded-ds-md border border-outline-strong px-4 text-caption font-semibold text-ink-primary hover:border-ds-accent">
          Browse AI Picks
        </Link>
      </div>

      {state === "loading" ? (
        <p className="py-12 text-center text-ink-secondary" role="status">Loading saved picks…</p>
      ) : state === "error" ? (
        <section className="my-8 rounded-ds-md border border-danger/30 bg-danger/5 p-5" role="alert">
          <p className="font-semibold text-ink-primary">Saved Picks could not load</p>
          <p className="mt-1 text-body-sm text-ink-secondary">{error}</p>
          <button type="button" onClick={() => void load()} className="mt-4 min-h-11 rounded-ds-md border border-outline-strong px-4 font-semibold text-ink-primary">Try again</button>
        </section>
      ) : items.length === 0 ? (
        <section className="py-16 text-center">
          <Bookmark className="mx-auto text-ink-tertiary" size={36} aria-hidden="true" />
          <h2 className="mt-4 font-display text-h2 font-bold text-ink-primary">No saved picks yet</h2>
          <p className="mt-2 text-body-sm text-ink-secondary">Open AI Picks and tap Save beside any selection you want to revisit.</p>
          <Link href="/picks" className="mt-6 inline-flex min-h-11 items-center rounded-ds-md bg-ds-accent px-5 font-semibold text-ds-accent-fg">See today’s picks</Link>
        </section>
      ) : (
        <>
          <ul className="grid gap-4 py-6 md:grid-cols-2" aria-label="Saved picks">
            {items.map((pick) => (
              <li key={pick.saved_id} className="rounded-ds-lg border border-outline-subtle bg-surface-raised p-5 shadow-sm">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-caption font-semibold uppercase tracking-wider text-ink-tertiary">{pick.flag} {pick.league_name}</p>
                    <h2 className="mt-2 font-display text-h3 font-bold text-ink-primary">{pick.home} v {pick.away}</h2>
                  </div>
                  <span className="shrink-0 rounded-full border border-outline-subtle px-2.5 py-1 text-ds-xs font-semibold text-ink-secondary">{statusLabel(pick)}</span>
                </div>
                <p className="mt-3 flex items-center gap-2 text-caption text-ink-secondary">
                  <CalendarClock size={15} aria-hidden="true" /> {dateLabel(pick.date)}
                </p>
                <div className="mt-4 rounded-ds-md border border-outline-subtle bg-surface-hover p-4">
                  <p className="text-ds-xs font-semibold uppercase tracking-widest text-ink-tertiary">{pick.market || "Selection"}</p>
                  <p className="mt-1 font-semibold text-ink-primary">{pick.selection || pick.pick_team || pick.pick_label}</p>
                  <p className="mt-2 text-caption text-ink-secondary">
                    Estimated chance <b className="text-ink-primary">{Math.round(pick.pick_prob * 100)}%</b>
                    {pick.fair_odds > 0 ? <> · Fair odds <b className="text-ink-primary">{pick.fair_odds.toFixed(2)}</b></> : null}
                  </p>
                  {pick.status === "void" && pick.void_reason ? <p className="mt-2 text-ds-xs text-ink-secondary">Void: {pick.void_reason}</p> : null}
                </div>
                <button
                  type="button"
                  disabled={removing === pick.saved_id}
                  onClick={async () => {
                    setRemoving(pick.saved_id);
                    setError(null);
                    try {
                      await api.deleteSavedPick(pick.saved_id);
                      touchSavedPickRevision();
                      if (items.length === 1 && page > 1) setPage((current) => current - 1);
                      else await load();
                    } catch (reason) {
                      setError(reason instanceof Error ? reason.message : "Could not remove this pick.");
                    } finally {
                      setRemoving(null);
                    }
                  }}
                  className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-ds-md border border-outline-subtle px-3 text-caption font-semibold text-ink-secondary hover:border-danger/50 hover:text-danger disabled:opacity-50"
                >
                  <Trash2 size={15} aria-hidden="true" /> {removing === pick.saved_id ? "Removing…" : "Remove"}
                </button>
              </li>
            ))}
          </ul>
          {error ? <p role="alert" className="mb-4 text-caption text-danger">{error}</p> : null}
          <Pagination page={page} totalPages={totalPages} onChange={setPage} totalItems={total} pageSize={PAGE_SIZE} itemNoun="saved picks" />
        </>
      )}
    </main>
  );
}
