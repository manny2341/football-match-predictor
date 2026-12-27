"use client";

import Link from "next/link";
import { useEffect, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { RECORD_NOTE, createRecordStore, recordLine } from "../../../shared/leagueRecord";

const store = createRecordStore(async () => {
  const board = await api.leaderboard();
  if (!board) throw new Error("Leaderboard unavailable.");
  return board.per_league;
});

function useLeagueRecords() {
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  useEffect(() => { void store.ensure(); }, []);
  return state;
}

/** Our record in a pick's league. Empty until loaded; LeagueRecordNote says so
 *  when it could not be. */
export function LeagueRecordLine({ league, name, className = "" }: { league: string; name?: string; className?: string }) {
  const { records } = useLeagueRecords();
  if (!records) return null;
  return (
    <p data-league-record={league} className={`text-caption leading-snug tabular-nums text-ink-tertiary ${className}`}>
      {recordLine(records.get(league), name || league)}
    </p>
  );
}

/** What the lines mean, once per list. */
export function LeagueRecordNote({ className = "" }: { className?: string }) {
  const { records, failed } = useLeagueRecords();
  if (!records && !failed) return null;
  return (
    <div role={failed ? "status" : undefined} className={`text-caption leading-relaxed text-ink-tertiary ${className}`}>
      {failed ? "Our league records didn't load. " : `${RECORD_NOTE} `}
      {failed ? (
        <button type="button" onClick={() => void store.retry()}
          className="inline-flex min-h-11 items-center font-semibold text-ds-accent underline-offset-2 hover:underline">
          Reload records
        </button>
      ) : (
        <Link href="/leaderboard"
          className="inline-flex min-h-11 items-center font-semibold text-ds-accent underline-offset-2 hover:underline">
          Compare every league
        </Link>
      )}
    </div>
  );
}
