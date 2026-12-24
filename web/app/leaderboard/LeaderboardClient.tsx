"use client";

import { Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type Leaderboard } from "@/lib/api";
import { SectionHeader } from "@/components/more/primitives";

interface LeaderboardResp extends Omit<Leaderboard, "per_league"> {
  source?: "live" | "empty";
  per_league: (Leaderboard["per_league"][number] & {
    /** False when the league has too few settled picks to state a rate.
     *  A percentage over one or two picks is noise presented as performance. */
    rated?: boolean;
    min_sample?: number;
  })[];
}

export default function LeaderboardClient({ initial }: { initial?: LeaderboardResp | null }) {
  // Seeded from the server render, so the table is in the HTML rather than
  // appearing ~2s later once the bundle has hydrated. The client still
  // refetches to pick up anything graded since the page was cached.
  const [data, setData] = useState<LeaderboardResp | null>(initial ?? null);
  const [state, setState] = useState<"loading" | "ready" | "error">(
    initial ? "ready" : "loading",
  );

  useEffect(() => {
    api.leaderboard()
      .then((d) => {
        if (!d) {
          if (!initial) setState("error");
          return;
        }
        setData(d as LeaderboardResp);
        setState("ready");
      })
      .catch(() => { if (!initial) setState("error"); });
  }, [initial]);

  if (state === "loading") {
    return (
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-4" role="status" aria-label="Loading leaderboard">
        <div className="h-8 w-56 bg-surface-hover/60 rounded-lg animate-pulse" />
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-surface-hover/60 animate-pulse" />)}
        </div>
        <div className="h-72 rounded-2xl bg-surface-hover/60 animate-pulse" />
      </div>
    );
  }

  if (state === "error" || !data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-14 sm:py-20 text-center space-y-5">
        <Trophy className="mx-auto text-ds-muted" size={36} strokeWidth={1.75} aria-hidden="true" />
        <h1 className="font-display text-h1 font-extrabold text-ink-primary">Leaderboard</h1>
        <p className="text-body text-ink-secondary max-w-lg mx-auto leading-relaxed">
          The live settled record is unavailable right now. We will not replace it with an old snapshot.
          Try again shortly, or inspect the public ledger directly.
        </p>
        <div className="pt-2 flex items-center justify-center gap-2 flex-wrap">
          <button type="button" onClick={() => window.location.reload()} className="motion-press inline-flex min-h-11 items-center bg-gradient-brand text-white font-semibold px-4 rounded-xl shadow-glow-brand hover:brightness-110 transition-all">
            Try again
          </button>
          <Link href="/track-record" className="motion-press inline-flex min-h-11 items-center border border-outline-strong text-ink-primary font-semibold px-4 rounded-xl hover:bg-surface-hover transition-all">
            View track record
          </Link>
        </div>
      </div>
    );
  }

  if (data.total === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-14 sm:py-20 text-center space-y-5">
        <Trophy className="mx-auto text-ds-muted" size={36} strokeWidth={1.75} aria-hidden="true" />
        <h1 className="font-display text-h1 font-extrabold text-ink-primary">Leaderboard</h1>
        <p className="text-body text-ink-secondary max-w-lg mx-auto leading-relaxed">
          The board fills as fixtures finish — every scored pick logs automatically.
          In-season leagues (MLS, Brasileirão, Liga MX, Argentine Primera, Nordic)
          contribute results now; Euro top-flights join once their 2026/27 seasons kick off.
        </p>
        <div className="pt-2 flex items-center justify-center gap-2 flex-wrap">
          <Link href="/picks" className="motion-press inline-flex min-h-11 items-center gap-1 bg-gradient-brand text-white font-semibold px-4 rounded-xl shadow-glow-brand hover:brightness-110 transition-all">
            See today's picks →
          </Link>
          <Link href="/track-record" className="motion-press inline-flex min-h-11 items-center gap-1 border border-outline-strong text-ink-primary font-semibold px-4 rounded-xl hover:bg-surface-hover transition-all">
            View track record
          </Link>
        </div>
      </div>
    );
  }

  const sourceLabel = "Live published picks — settled results only";

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 sm:py-10 space-y-8">
      {/* Hero — premium glass card, same visual language as Accumulator */}
      <header className="relative overflow-hidden rounded-3xl border border-gold/20 bg-gradient-to-br from-gold/8 via-surface-raised to-surface-hover p-5 sm:p-6 shadow-xl">
        <div className="absolute -top-16 -right-10 w-48 h-48 rounded-full bg-gold opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -bottom-20 -left-8 w-48 h-48 rounded-full bg-ng-green opacity-8 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="relative flex items-start gap-3 sm:gap-4">
          <div className="shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-gold to-amber-500 grid place-items-center text-white shadow-glow-gold"><Trophy size={26} strokeWidth={2} aria-hidden="true" /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <h1 className="min-w-0 font-display text-[26px] font-extrabold leading-tight text-ink-primary min-[375px]:text-[30px] sm:text-hero">Leaderboard</h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-info/10 border border-info/30 text-info text-caption font-semibold">
                {sourceLabel}
              </span>
            </div>
            <p className="text-body-sm text-ink-secondary max-w-2xl leading-relaxed">
              Per-league accuracy for every league the model covers. Every scored pick
              joins automatically as fixtures finish — no cherry-picking, no deleted rows.
            </p>
          </div>
        </div>
      </header>

      {/* Headline metrics */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <HeadlineTile label="Total picks" value={data.total.toLocaleString()} accent="neutral" />
        <HeadlineTile label="Correct" value={data.correct.toLocaleString()} accent="green" />
        <HeadlineTile label="Hit rate" value={`${Math.round(data.rate * 100)}%`} accent="gold" />
      </div>

      {/* Per-league */}
      <section className="space-y-3">
        <SectionHeader
          title="Per-league hit rate"
          hint={`${data.per_league.length} league${data.per_league.length === 1 ? "" : "s"}`}
        />
        <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm overflow-hidden">
          <table className="w-full table-fixed" aria-label="Hit rate by league">
            <thead className="text-caption text-ink-tertiary uppercase tracking-widest font-bold border-b border-outline-subtle bg-surface-hover">
              <tr>
                <th scope="col" className="w-[47%] py-3 pl-3 sm:w-[40%] sm:p-3 sm:pl-4 text-left">League</th>
                <th scope="col" className="w-[24%] py-3 text-right sm:w-[20%] sm:p-3">Hit %</th>
                <th scope="col" className="w-[29%] py-3 pr-3 text-right sm:w-[20%] sm:p-3">Picks</th>
                <th scope="col" className="w-[20%] p-3 text-right pr-4 hidden sm:table-cell">Avg conf.</th>
              </tr>
            </thead>
            <tbody>
          {data.per_league.map((l, i) => {
            const rate = l.rate * 100;
            const tone = rate >= 70 ? "text-ds-accent" : rate >= 55 ? "text-ds-warn" : "text-ink-secondary";
            const rated = l.rated ?? l.n >= 5;
            return (
              <tr
                key={l.league}
                className={`text-body-sm ${
                  i < data.per_league.length - 1 ? "border-b border-outline-subtle/60" : ""
                }`}
              >
                <th scope="row" className="py-3 pl-3 text-left sm:p-3 sm:pl-4 font-normal">
                  <span className="flex items-center gap-2 min-w-0">
                  <span className="text-caption text-ink-tertiary tabular-nums font-semibold shrink-0">#{i + 1}</span>
                  <span aria-hidden="true">{l.flag}</span>
                  <span className="text-ink-primary font-semibold truncate">{l.name}</span>
                  </span>
                </th>
                <td className={`py-3 text-right sm:p-3 font-display font-extrabold tabular-nums ${
                  !rated ? "text-ink-tertiary" : tone
                }`}>
                  {/* Withhold the rate below the API's minimum sample. The
                      record still shows in the next column — 3/3 is honest,
                      "100.0%" over three picks is not. */}
                  {!rated
                    ? <span className="text-caption font-normal">too few</span>
                    : `${rate.toFixed(1)}%`}
                </td>
                <td className="py-3 pr-3 text-right text-ink-tertiary tabular-nums sm:p-3">
                  {l.correct}/{l.n}
                </td>
                <td className="p-3 text-right pr-4 text-ink-tertiary tabular-nums hidden sm:table-cell">
                  {"avg_conf" in l && typeof l.avg_conf === "number"
                    ? `${Math.round(l.avg_conf * 100)}%`
                    : "—"}
                </td>
              </tr>
            );
          })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Confidence buckets */}
      {data.per_bucket.length > 0 && (
        <section className="space-y-3">
          <SectionHeader
            title="By estimated chance"
            hint="Calibration check — do our 80% picks really hit 80%?"
          />
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {data.per_bucket.map((b) => {
              const rate = b.rate * 100;
              const rated = b.rated ?? b.n >= 10;
              const cls = rate >= 70 ? "text-ds-accent border-ng-green/40 bg-ng-green/5"
                : rate >= 55 ? "text-ds-warn border-gold/40 bg-gold/5"
                : "text-ink-secondary border-outline-subtle bg-surface-base/60";
              return (
                <div key={b.label} className={`rounded-2xl border p-3 text-center ${cls} backdrop-blur-sm`}>
                  <div className="text-caption uppercase tracking-widest font-bold opacity-80">
                    {b.label}
                  </div>
                  <div className="font-display font-extrabold text-2xl tabular-nums mt-1">
                    {rated ? `${Math.round(rate)}%` : <span className="text-base text-ink-tertiary">too few</span>}
                  </div>
                  <div className="text-caption text-ink-tertiary mt-0.5">
                    {b.correct}/{b.n}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <p className="text-caption text-ink-tertiary pt-2">
        Every row is a settled live pick published before kickoff. Rehash the Track Record slate fingerprints to verify the publication ledger.
      </p>
    </div>
  );
}

function HeadlineTile({ label, value, accent }: { label: string; value: string; accent: "green" | "gold" | "neutral" }) {
  const cls = accent === "green" ? "text-ds-accent"
    : accent === "gold" ? "text-ds-warn"
    : "text-ink-primary";
  return (
    <div className="rounded-2xl border border-outline-subtle bg-surface-raised px-1.5 py-3 text-center min-w-0 sm:p-4">
      <div className="text-caption text-ink-tertiary font-semibold sm:uppercase sm:tracking-widest">
        {label}
      </div>
      <div className={`font-display text-[22px] font-extrabold tabular-nums mt-1 sm:text-3xl ${cls}`}>
        {value}
      </div>
    </div>
  );
}
