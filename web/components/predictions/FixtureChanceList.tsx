import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ListedFixture } from "@/lib/fixtureLists";
import { KickoffTime } from "@/components/KickoffTime";

/**
 * Rows of fixtures, each linking to its match page, with the model's
 * home/draw/away chances where there are any. Pure render, no hooks.
 *
 * Chances are labelled 1, X and 2, the way a Nigerian reader sees them on a
 * coupon, and the likeliest is bold, as on the match page. They are
 * estimates, not picks; the page around the list says so.
 */

const pct = (p: number) => `${Math.round(p * 100)}%`;

const NOTE: Record<NonNullable<ListedFixture["note"]>, string> = {
  "national-or-uefa": "No public chances",
  "preview-only": "Preview only",
  unpriced: "Preview",
  loading: "Loading chances…",
};

function Chances({ f }: { f: ListedFixture }) {
  if (!f.chances) {
    return (
      <span className="shrink-0 text-ds-xs text-ink-tertiary">{NOTE[f.note ?? "unpriced"]}</span>
    );
  }
  const cells = [
    { k: "1", label: `${f.home} win`, p: f.chances.home },
    { k: "X", label: "Draw", p: f.chances.draw },
    { k: "2", label: `${f.away} win`, p: f.chances.away },
  ];
  const top = Math.max(...cells.map((c) => c.p));
  return (
    <span className="flex shrink-0 gap-1" aria-label={cells.map((c) => `${c.label} ${pct(c.p)}`).join(", ")}>
      {cells.map((c) => (
        <span
          key={c.k}
          aria-hidden="true"
          className={`flex w-11 flex-col items-center rounded-ds-sm border py-0.5 tabular-nums ${
            c.p === top ? "border-ds-accent/50 bg-ds-accent/10" : "border-outline-subtle"}`}
        >
          <span className="text-[10px] leading-tight text-ink-tertiary">{c.k}</span>
          <span className={`text-ds-xs leading-tight ${c.p === top ? "font-bold text-ink-primary" : "text-ink-secondary"}`}>
            {pct(c.p)}
          </span>
        </span>
      ))}
    </span>
  );
}

export function FixtureChanceList({ fixtures, meta = "competition" }: {
  fixtures: ListedFixture[];
  /** What the second line shows: "competition" the kick-off time and
   *  competition, "day" the day, time and competition, "dayTime" the day and
   *  time only (a list inside one competition), "time" the time only. */
  meta?: "competition" | "day" | "dayTime" | "time";
}) {
  return (
    <ul className="divide-y divide-outline-subtle overflow-hidden rounded-ds-md border border-outline-subtle">
      {fixtures.map((f) => (
        <li key={`${f.slug}-${f.t}`}>
          <Link
            href={`/predictions/${f.slug}`}
            // Phones have no hover, so the row needs its own tap cues: the
            // chevron says "opens", the pressed state answers the tap. The
            // boxed 1/X/2 cells otherwise read as coupon buttons (owner, 23 Nov).
            className="flex min-h-14 items-center gap-3 px-3 py-2 transition-colors hover:bg-ds-hover active:bg-ds-hover"
          >
            <span className="min-w-0 flex-1">
              <span className="block break-words text-ds-sm font-semibold leading-snug text-ink-primary">
                {f.home} vs {f.away}
              </span>
              <span className="block truncate text-ds-xs text-ink-tertiary tabular-nums">
                <KickoffTime value={f.t} precision={f.dateOnly ? "date" : "datetime"} show={meta === "day" || meta === "dayTime" ? "relDayTime" : "time"} />
                {(meta === "competition" || meta === "day") && (
                  <> · <span aria-hidden="true">{f.flag} </span>{f.competition}</>
                )}
              </span>
            </span>
            <Chances f={f} />
            <ChevronRight size={16} aria-hidden="true" className="-ml-1 shrink-0 text-ink-tertiary" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
