"use client";

import { AlertTriangle, RefreshCw, TableProperties } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, type League, type StandingsEnvelope } from "@/lib/api";
import { Button, Select } from "@/components/ui";

export default function StandingsClient() {
  const [leagues, setLeagues] = useState<League[]>([]);
  const [league, setLeague] = useState("E0");
  const [data, setData] = useState<StandingsEnvelope | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    api.leagues()
      .then((rows) => {
        const domestic = rows.filter((row) => !row.elo_only && !row.coming_soon);
        setLeagues(domestic);
        if (!domestic.some((row) => row.code === league) && domestic[0]) setLeague(domestic[0].code);
      })
      .catch(() => setLeagues([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    setError("");
    api.standings(league)
      .then((next) => {
        if (cancelled) return;
        setData(next);
        setState("ready");
      })
      .catch((reason) => {
        if (cancelled) return;
        setData(null);
        setError(reason instanceof Error ? reason.message : "The league table is unavailable.");
        setState("error");
      });
    return () => { cancelled = true; };
  }, [league, retry]);

  const options = useMemo(() => leagues.map((row) => ({
    value: row.code,
    label: `${row.flag} ${row.name}`,
  })), [leagues]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:py-10">
      <header className="relative overflow-hidden rounded-3xl border border-ds-accent/20 bg-gradient-to-br from-ds-accent/10 via-surface-raised to-surface-hover p-5 shadow-xl sm:p-6">
        <div className="relative flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-ds-accent text-ds-accent-fg shadow-glow-brand">
            <TableProperties size={24} aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-display text-hero font-extrabold leading-tight text-ink-primary">League tables</h1>
            <p className="mt-1 max-w-2xl text-body-sm leading-relaxed text-ink-secondary">
              Compare a team&apos;s current position, points, goal difference and last five completed matches before you make your own decision.
            </p>
          </div>
        </div>
      </header>

      <section aria-labelledby="choose-league" className="relative z-20 rounded-2xl border border-outline-subtle bg-surface-raised/70 p-4 backdrop-blur-sm">
        <label id="choose-league" className="mb-2 block text-caption font-bold uppercase tracking-widest text-ink-tertiary">Choose league</label>
        <Select value={league} onChange={setLeague} options={options} ariaLabel="Choose league table" />
      </section>

      {state === "loading" && (
        <div role="status" aria-label="Loading league table" className="space-y-2 rounded-2xl border border-outline-subtle bg-surface-raised/60 p-4">
          <div className="h-8 w-52 animate-pulse rounded-lg bg-surface-hover" />
          {[0, 1, 2, 3, 4, 5].map((row) => <div key={row} className="h-12 animate-pulse rounded-lg bg-surface-hover/70" />)}
        </div>
      )}

      {state === "error" && (
        <div role="alert" className="rounded-2xl border border-ds-warn/40 bg-ds-warn/10 p-5 text-center">
          <AlertTriangle className="mx-auto text-ds-warn" aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-ink-primary">Table unavailable</h2>
          <p className="mx-auto mt-1 max-w-lg text-body-sm text-ink-secondary">{error}</p>
          <Button className="mt-4" icon={RefreshCw} onClick={() => setRetry((value) => value + 1)}>Try again</Button>
        </div>
      )}

      {state === "ready" && data && (
        <section aria-labelledby="league-table-title" className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="league-table-title" className="text-h2 font-bold text-ink-primary">{data.flag} {data.name}</h2>
              <p className="text-caption text-ink-tertiary">Season {data.season} · results through {new Date(`${data.updated}T00:00:00`).toLocaleDateString()}</p>
            </div>
            <span className="rounded-full border border-outline-subtle bg-surface-raised px-3 py-1 text-caption font-semibold text-ink-secondary">{data.table.length} teams</span>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-outline-subtle bg-surface-raised/70 backdrop-blur-sm">
            <table className="w-full min-w-[720px] text-body-sm" aria-describedby="standings-note">
              <thead className="border-b border-outline-subtle bg-surface-hover text-caption uppercase tracking-widest text-ink-tertiary">
                <tr>
                  <th scope="col" className="sticky left-0 z-10 w-12 bg-surface-hover p-3 text-right">Pos</th>
                  <th scope="col" className="sticky left-12 z-10 min-w-48 bg-surface-hover p-3 text-left">Team</th>
                  {[["P", "Played"], ["W", "Won"], ["D", "Drawn"], ["L", "Lost"], ["GF", "Goals for"], ["GA", "Goals against"], ["GD", "Goal difference"], ["Pts", "Points"]].map(([short, full]) => (
                    <th key={short} scope="col" title={full} className="p-3 text-right">{short}</th>
                  ))}
                  <th scope="col" className="min-w-36 p-3 text-left">Last 5</th>
                </tr>
              </thead>
              <tbody>
                {data.table.map((row, index) => (
                  <tr key={row.team} className={index < data.table.length - 1 ? "border-b border-outline-subtle/60" : ""}>
                    <td className="sticky left-0 bg-surface-raised p-3 text-right font-bold tabular-nums text-ink-tertiary">{row.position}</td>
                    <th scope="row" className="sticky left-12 bg-surface-raised p-3 text-left font-semibold text-ink-primary">{row.team}</th>
                    <td className="p-3 text-right tabular-nums">{row.played}</td>
                    <td className="p-3 text-right tabular-nums">{row.won}</td>
                    <td className="p-3 text-right tabular-nums">{row.drawn}</td>
                    <td className="p-3 text-right tabular-nums">{row.lost}</td>
                    <td className="p-3 text-right tabular-nums">{row.goals_for}</td>
                    <td className="p-3 text-right tabular-nums">{row.goals_against}</td>
                    <td className="p-3 text-right font-semibold tabular-nums">{row.goal_difference > 0 ? "+" : ""}{row.goal_difference}</td>
                    <td className="p-3 text-right font-extrabold tabular-nums text-ds-accent">{row.points}</td>
                    <td className="p-3">
                      <span className="flex gap-1" aria-label={`Last five: ${row.form.join(", ")}`}>
                        {row.form.map((result, resultIndex) => (
                          <span key={`${result}-${resultIndex}`} className={`grid h-7 w-7 place-items-center rounded-full text-[10px] font-bold ${
                            result === "W" ? "bg-ds-accent/15 text-ds-accent" : result === "D" ? "bg-ds-warn/15 text-ds-warn" : "bg-danger/15 text-danger"
                          }`}>{result}</span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p id="standings-note" className="flex items-start gap-2 text-caption leading-relaxed text-ink-tertiary">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            {data.note}
          </p>
        </section>
      )}
    </div>
  );
}
