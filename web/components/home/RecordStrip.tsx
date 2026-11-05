import Link from "next/link";
import type { PicksHistoryResponse } from "@/lib/api";

/**
 * The live record, one glance, under the hero.
 *
 * Every figure is read from /picks/history's all_time block, which counts
 * picks_history rows with correct IS NOT NULL: the same definition the Track
 * Record page uses. Nothing here is typed in. When the summary is missing the
 * strip says so and shows no number, because a stale or invented figure on the
 * first screen is the one thing this product cannot afford.
 *
 * It replaces the "7/10 correct in this recent sample" line, which was a
 * ten-pick window: noisy, and free to look better or worse than the record.
 */
export function RecordStrip({ history }: { history: PicksHistoryResponse | null }) {
  const all = history?.all_time;
  if (!all || !all.graded) {
    return (
      <section aria-label="Live record" className="home-feature-panel rounded-ds-xl border px-5 py-4 text-ds-sm text-ds-muted">
        The live record could not be loaded just now.{" "}
        <Link href="/track-record" className="font-semibold text-ds-accent underline underline-offset-2">See every result on the Track Record</Link>.
      </section>
    );
  }
  const lost = all.graded - all.hits;
  const pct = (all.hits / all.graded) * 100;
  const since = formatDay(all.first_graded);
  const latest = formatDay(history?.latest_graded_date ?? null);
  const pending = history?.pending_count ?? 0;

  return (
    <section aria-labelledby="live-record" className="home-feature-panel rounded-ds-xl border p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="live-record" className="flex items-center gap-2 text-ds-xs font-semibold uppercase tracking-wide text-ds-subtle">
          <span className="h-2 w-2 rounded-ds-full bg-ds-accent" aria-hidden="true" />
          Live record{since ? ` since ${since}` : ""}
        </h2>
        <Link href="/track-record" className="inline-flex min-h-11 items-center text-ds-sm font-semibold text-ds-accent hover:underline">
          See every result →
        </Link>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
        <Figure label="picks graded" value={all.graded.toLocaleString("en-NG")} />
        <Figure label="won" value={all.hits.toLocaleString("en-NG")} />
        <Figure label="lost" value={lost.toLocaleString("en-NG")} />
        <Figure label="of graded picks won" value={`${pct.toFixed(1)}%`} />
      </dl>
      <p className="mt-4 text-ds-xs leading-relaxed text-ds-subtle">
        Counted from every pick we published before kickoff and graded after the final whistle.
        {pending ? ` ${pending.toLocaleString("en-NG")} more are waiting for their result.` : ""}
        {latest ? ` Latest graded match: ${latest}.` : ""}
      </p>
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dd className="font-display text-[28px] font-bold leading-none tabular-nums text-ds-fg sm:text-[32px]">{value}</dd>
      <dt className="mt-1 text-ds-xs text-ds-muted">{label}</dt>
    </div>
  );
}

function formatDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(String(iso).slice(0, 10) + "T12:00:00Z");
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
