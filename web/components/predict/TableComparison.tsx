"use client";

import { ChevronDown, TableProperties } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FormLegend, StandingsCompactTable } from "@/components/StandingsCompactTable";
import { Card, CardHeader } from "@/components/ui/Card";
import { api, type StandingRow, type StandingsEnvelope } from "@/lib/api";
import { standingsHref } from "@/lib/standingsCompare";
import {
  COMPARISON_ROWS, DOMESTIC_NOTE, FORM_LABEL, compareInTable, describeDomestic,
  type DomesticPosition, type DomesticTables,
} from "../../../shared/leagueTable";

/** One request per league while the reader moves between its matches. Only
 *  successes are kept, so a failure is always asked again. */
const FRESH_MS = 5 * 60_000;
const cache = new Map<string, { at: number; data: StandingsEnvelope }>();

const shortDay = (iso: string) => new Date(`${iso}T00:00:00`)
  .toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

const TONE = { W: "text-ds-accent", D: "text-ds-warn", L: "text-danger" } as const;

function FormLetters({ form }: { form: StandingRow["form"] }) {
  return (
    <span className="inline-flex gap-0.5 font-bold sm:gap-1.5">
      {form.map((result, index) => <span key={index} className={TONE[result]}>{result}</span>)}
    </span>
  );
}

const ROWS: { label: string; value: (row: StandingRow) => React.ReactNode }[] = [
  ...COMPARISON_ROWS,
  { label: FORM_LABEL, value: (r) => <FormLetters form={r.form} /> },
];

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-ds-sm text-ds-muted">
      <span>The league table didn&apos;t load.</span>
      <button type="button" onClick={onRetry}
        className="min-h-11 rounded-ds-md px-3 font-semibold text-ds-accent hover:bg-ds-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ds-accent">
        Try again
      </button>
    </div>
  );
}

function LoadingTable() {
  return (
    <div role="status" aria-label="Loading the league table" className="space-y-2">
      <div className="h-4 w-4/5 animate-pulse rounded-ds-sm bg-ds-hover" />
      <div className="h-52 animate-pulse rounded-ds-md bg-ds-hover" />
    </div>
  );
}

function SideBySide<T>({ caption, teams, rows, sides }: {
  caption: string;
  teams: [string, string];
  rows: { label: string; value: (side: T) => React.ReactNode }[];
  sides: [T | null, T | null];
}) {
  return (
    <table className="mt-3 w-full table-fixed text-ds-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-ds-border align-bottom">
          <td className="w-[32%] sm:w-[36%]" />
          {teams.map((team) => (
            <th key={team} scope="col" className="px-1 pb-2 text-center font-semibold leading-snug text-ds-fg [overflow-wrap:anywhere]">{team}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, value }) => (
          <tr key={label} className="border-b border-ds-border last:border-0">
            <th scope="row" className="py-2 pr-1 text-left text-ds-xs font-normal text-ds-subtle">{label}</th>
            {sides.map((side, index) => (
              <td key={index} className="px-1 py-2 text-center font-semibold tabular-nums text-ds-fg">
                {side ? value(side) : <span className="font-normal text-ds-subtle">–</span>}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const DOMESTIC_ROWS: { label: string; value: (side: DomesticPosition) => React.ReactNode }[] = [
  { label: "League", value: (d) => d.name },
  { label: "Season", value: (d) => d.season.replace("/", "-") },
  ...ROWS.map(({ label, value }) => ({ label, value: (d: DomesticPosition) => value(d.row) })),
  { label: "Results up to", value: (d) => shortDay(d.updated) },
];

/** A European tie: each club in its own league. Mount with a key per match. */
export function DomesticComparison({ home, away }: { home: string; away: string }) {
  const [data, setData] = useState<DomesticTables | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    api.domesticTables(home, away)
      .then((next) => { if (!cancelled) setData(next); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [home, away, attempt]);

  const sides = data ? [data.home, data.away].filter((d) => d !== null) : [];
  return (
    <Card as="section">
      <CardHeader title="Domestic league form" icon={TableProperties} headingLevel="h2" />
      {failed ? <LoadFailed onRetry={() => setAttempt((n) => n + 1)} /> : !data ? <LoadingTable /> : (
        <>
          <p className="text-ds-sm font-medium leading-relaxed text-ds-fg">{describeDomestic(home, away, data)}</p>
          {sides.length > 0 && (
            <>
              <SideBySide caption={`${home} and ${away}, each in their own league`} teams={[home, away]}
                rows={DOMESTIC_ROWS} sides={[data.home, data.away]} />
              <p className="mt-3 text-ds-xs leading-relaxed text-ds-subtle">{DOMESTIC_NOTE}</p>
              <div className="mt-1 flex flex-wrap gap-x-5">
                {[...new Map(sides.map((d) => [d.league, d.name]))].map(([league, name]) => (
                  <Link key={league} href={standingsHref({ league })}
                    className="inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent underline-offset-2 hover:underline">
                    Open the {name} table
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
}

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
        <LoadFailed onRetry={() => setAttempt((n) => n + 1)} />
      ) : !data || !compared ? (
        <LoadingTable />
      ) : (
        <>
          <p className="text-ds-sm font-medium leading-relaxed text-ds-fg">{compared.summary}</p>

          {(compared.home || compared.away) && (
            <SideBySide caption={`${home} and ${away} in the ${data.name} table`} teams={[home, away]}
              rows={ROWS} sides={[compared.home, compared.away]} />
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
            {shortDay(data.updated)}.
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
