import type { StandingRow } from "@/lib/api";

const DOT = { W: "bg-ds-accent", D: "bg-ds-warn", L: "bg-danger" } as const;

/** Last five results as dots, oldest to newest. */
export function FormDots({ form }: { form: StandingRow["form"] }) {
  return (
    <span className="inline-flex gap-[3px]" role="img" aria-label={form.length ? `Last five: ${form.join(", ")}` : "No results yet"}>
      {form.map((result, index) => (
        <span key={`${result}-${index}`} aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${DOT[result]}`} />
      ))}
    </span>
  );
}

export function FormLegend({ className = "" }: { className?: string }) {
  return (
    <p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-ink-tertiary ${className}`}>
      {([["W", "Won"], ["D", "Drew"], ["L", "Lost"]] as const).map(([result, label]) => (
        <span key={result} className="inline-flex items-center gap-1">
          <span className={`h-2.5 w-2.5 rounded-full ${DOT[result]}`} aria-hidden="true" />{label}
        </span>
      ))}
      <span>· Form reads oldest to newest</span>
    </p>
  );
}

/**
 * The columns a league table is read by, fitting a phone without sideways
 * scrolling. Shared by the League tables page and the Match Predictor so the
 * two can never show different columns for the same table.
 */
export function StandingsCompactTable({ rows, highlight = [], pinHeader = false, phoneForm = true, describedBy }: {
  rows: StandingRow[];
  /** Teams to mark: the two sides of the match being checked. */
  highlight?: string[];
  /** Keep the labels under the site header while the page scrolls. */
  pinHeader?: boolean;
  /** False drops the Form column on a phone, where a narrower box would
   *  otherwise cut club names short. */
  phoneForm?: boolean;
  describedBy?: string;
}) {
  return (
    <table className="w-full table-fixed text-body-sm" aria-describedby={describedBy}>
      <thead className="text-[11px] font-semibold uppercase tracking-wide text-ink-tertiary">
        <tr>
          {[
            { label: "#", title: "Position", cls: "w-8 rounded-tl-2xl text-right" },
            { label: "Team", title: "Team", cls: "text-left" },
            { label: "P", title: "Played", cls: "w-8 text-right" },
            { label: "GD", title: "Goal difference", cls: "w-10 text-right" },
            { label: "Pts", title: "Points", cls: "w-10 text-right" },
            { label: "Form", title: "Last five results", cls: `w-[76px] rounded-tr-2xl text-left ${phoneForm ? "" : "max-sm:hidden"}` },
          ].map((c) => (
            <th key={c.label} scope="col" title={c.title}
              className={`${pinHeader ? "sticky top-[69px] z-10 " : ""}border-b border-outline-subtle bg-surface-hover px-1.5 py-2 ${c.cls}`}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const marked = highlight.includes(row.team);
          return (
            <tr key={row.team} data-marked={marked || undefined}
              className={`${index < rows.length - 1 ? "border-b border-outline-subtle/60" : ""} ${marked ? "bg-ng-green/15" : ""}`}>
              <td className={`px-1.5 py-2 text-right font-bold tabular-nums ${marked ? "text-ink-primary" : "text-ink-tertiary"}`}>{row.position}</td>
              <th scope="row" className={`truncate px-1.5 py-2 text-left text-ink-primary ${marked ? "font-extrabold" : "font-semibold"}`}>
                {row.team}{marked && <span className="sr-only"> (in your match)</span>}
              </th>
              <td className="px-1.5 py-2 text-right tabular-nums text-ink-secondary">{row.played}</td>
              <td className="px-1.5 py-2 text-right tabular-nums text-ink-secondary">{row.goal_difference > 0 ? "+" : ""}{row.goal_difference}</td>
              <td className="px-1.5 py-2 text-right font-extrabold tabular-nums text-ds-accent">{row.points}</td>
              <td className={`px-1.5 py-2 ${phoneForm ? "" : "max-sm:hidden"}`}><FormDots form={row.form} /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
