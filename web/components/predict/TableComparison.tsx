"use client";

import { ChevronDown, TableProperties } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FormLegend, StandingsCompactTable } from "@/components/StandingsCompactTable";
import { Card, CardHeader } from "@/components/ui/Card";
import { api, type StandingRow, type StandingsEnvelope } from "@/lib/api";
import { compareInTable, ordinal, standingsHref } from "@/lib/standingsCompare";

/** One request per league while the reader moves between its matches. Only
 *  successes are kept, so a failure is always asked again. */
const FRESH_MS = 5 * 60_000;
const cache = new Map<string, { at: number; data: StandingsEnvelope }>();

const TONE = { W: "text-ds-accent", D: "text-ds-warn", L: "text-danger" } as const;

function FormLetters({ form }: { form: StandingRow["form"] }) {
  return (
    <span className="inline-flex gap-1.5 font-bold">
      {form.map((result, index) => <span key={index} className={TONE[result]}>{result}</span>)}
    </span>
  );
}

const signed = (n: number) => `${n > 0 ? "+" : ""}${n}`;
const ROWS: { label: string; value: (row: StandingRow) => React.ReactNode }[] = [
  { label: "Position", value: (r) => ordinal(r.position) },
  { label: "Points", value: (r) => r.points },
  { label: "Played", value: (r) => r.played },
  { label: "Won–drawn–lost", value: (r) => `${r.won}–${r.drawn}–${r.lost}` },
  { label: "Goals for–against", value: (r) => `${r.goals_for}–${r.goals_against}` },
  { label: "Goal difference", value: (r) => signed(r.goal_difference) },
  { label: "Last five, newest last", value: (r) => <FormLetters form={r.form} /> },
];

/**
 * Where the two teams stand in their league, beside the prediction.
 *
 * Context for the reader's own judgement. The model does not take league
 * position as an input, and the card says so, because sitting next to a
 * prediction would otherwise suggest it does.
 */
export function TableComparison({ league, home, away }: { league: string; home: string; away: string }) {
  const [data, setData] = useState<StandingsEnvelope | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const hit = cache.get(league);
    if (hit && Date.now() - hit.at < FRESH_MS) { setData(hit.data); return; }
    setData(null);
    api.standings(league)
      .then((next) => {
        cache.set(league, { at: Date.now(), data: next });
        if (!cancelled) setData(next);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [league, attempt]);

  const compared = data ? compareInTable(data.table, home, away) : null;

  return (
    <Card as="section">
      <CardHeader title="League table" icon={TableProperties} headingLevel="h2"
        meta={data ? `Season ${data.season}` : undefined} />

      {failed ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-ds-sm text-ds-muted">
          <span>The league table didn&apos;t load.</span>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}
            className="min-h-11 rounded-ds-md px-3 font-semibold text-ds-accent hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
            Try again
          </button>
        </div>
      ) : !data || !compared ? (
        <div role="status" aria-label="Loading the league table" className="space-y-2">
          <div className="h-4 w-4/5 animate-pulse rounded-ds-sm bg-ds-hover" />
          <div className="h-52 animate-pulse rounded-ds-md bg-ds-hover" />
        </div>
      ) : (
        <>
          <p className="text-ds-sm font-medium leading-relaxed text-ds-fg">{compared.summary}</p>

          {(compared.home || compared.away) && (
            <table className="mt-3 w-full table-fixed text-ds-sm">
              <caption className="sr-only">{home} and {away} in the {data.name} table</caption>
              <thead>
                <tr className="border-b border-ds-border align-bottom">
                  <td className="w-[36%]" />
                  {[home, away].map((team) => (
                    <th key={team} scope="col" className="px-1 pb-2 text-center font-semibold leading-snug text-ds-fg [overflow-wrap:anywhere]">{team}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map(({ label, value }) => (
                  <tr key={label} className="border-b border-ds-border last:border-0">
                    <th scope="row" className="py-2 pr-1 text-left text-ds-xs font-normal text-ds-subtle">{label}</th>
                    {[compared.home, compared.away].map((row, side) => (
                      <td key={side} className="px-1 py-2 text-center font-semibold tabular-nums text-ds-fg">
                        {row ? value(row) : <span className="font-normal text-ds-subtle">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* Opens in place: leaving the page would lose the result. */}
          <details className="group/table mt-3 rounded-ds-md border border-ds-border">
            <summary className="flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 px-3 text-ds-sm font-medium text-ds-fg">
              See the full {data.name} table
              <ChevronDown size={16} className="shrink-0 transition-transform duration-ds group-open/table:rotate-180" aria-hidden="true" />
            </summary>
            <StandingsCompactTable rows={data.table} highlight={[home, away]} phoneForm={false} />
            <FormLegend className="border-t border-outline-subtle px-3 py-2 max-sm:hidden" />
          </details>

          <p className="mt-3 text-ds-xs leading-relaxed text-ds-subtle">
            Worked out from results up to{" "}
            {new Date(`${data.updated}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}.
            Official points deductions and tie-breaks may differ. League position is not an input to the prediction.
          </p>
          <Link href={standingsHref({ league, home, away })}
            className="mt-1 inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent underline-offset-2 hover:underline">
            Open in League tables
          </Link>
        </>
      )}
    </Card>
  );
}
