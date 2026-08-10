"use client";

import { Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type Leaderboard } from "@/lib/api";
import { SectionHeader } from "@/components/more/primitives";

interface LeaderboardResp extends Omit<Leaderboard, "per_league"> {
  source?: "live" | "backtest" | "live+backtest" | "empty";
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
      .then((d) => { setData(d as LeaderboardResp); setState("ready"); })
      .catch(() => { if (!initial) setState("error"); });
  }, [initial]);

  if (state === "loading") {
    return (
      <div className="max-w-5xl mx-auto px-4 py-8 space-y-4">
        <div className="h-8 w-56 bg-surface-hover/60 rounded-lg animate-pulse" />
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-surface-hover/60 animate-pulse" />)}
        </div>
        <div className="h-72 rounded-2xl bg-surface-hover/60 animate-pulse" />
      </div>
    );
  }

  if (state === "error" || !data || data.total === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-14 sm:py-20 text-center space-y-5">
        <div className="text-4xl"><Trophy size={16} strokeWidth={2} aria-hidden="true" /></div>
        <h1 className="font-display text-h1 font-extrabold text-ink-primary">Leaderboard</h1>
        <p className="text-body text-ink-secondary max-w-lg mx-auto leading-relaxed">
          The board fills as fixtures finish — every scored pick logs automatically.
          In-season leagues (MLS, Brasileirão, Liga MX, Argentine Primera, Nordic)
          contribute results now; Euro top-flights join once their 2026/27 seasons kick off.
        </p>
        <div className="pt-2 flex items-center justify-center gap-2 flex-wrap">
          <Link href="/picks" className="motion-press inline-flex items-center gap-1.5 bg-gradient-brand text-white font-semibold px-4 py-2.5 rounded-xl shadow-glow-brand hover:brightness-110 transition-all">
            See today's picks →
          </Link>
          <Link href="/track-record" className="motion-press inline-flex items-center gap-1.5 border border-outline-strong text-ink-primary font-semibold px-4 py-2.5 rounded-xl hover:bg-surface-hover transition-all">
            View track record
          </Link>
        </div>
      </div>
    );
  }

  const source = data.source ?? "live";
  const sourceLabel =
    source === "live" ? "Live published picks — settled results only"
    : source === "empty" ? "No settled picks yet"
    : "Live published picks";

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 sm:py-10 space-y-8">
      {/* Hero — premium glass card, same visual language as Accumulator */}
      <header className="relative overflow-hidden rounded-3xl border border-gold/20 bg-gradient-to-br from-gold/8 via-surface-raised to-surface-hover p-5 sm:p-6 shadow-xl">
        <div className="absolute -top-16 -right-10 w-48 h-48 rounded-full bg-gold opacity-10 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -bottom-20 -left-8 w-48 h-48 rounded-full bg-ng-green opacity-8 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="relative flex items-start gap-4">
          <div className="shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-amber-300 via-gold to-amber-500 grid place-items-center text-white text-2xl shadow-glow-gold"><Trophy size={16} strokeWidth={2} aria-hidden="true" /></div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <h1 className="font-display text-hero font-extrabold text-ink-primary leading-tight">Leaderboard</h1>
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-info/10 border border-info/30 text-info text-caption font-semibold">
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
      <div className="grid grid-cols-3 gap-3">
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
          <div className="grid grid-cols-[1.6fr_1fr_1fr_1fr] text-caption text-ink-tertiary uppercase tracking-widest font-bold border-b border-outline-subtle bg-surface-hover">
            <div className="p-3 pl-4">League</div>
            <div className="p-3 text-right">Hit %</div>
            <div className="p-3 text-right">Picks</div>
            <div className="p-3 text-right pr-4 hidden sm:block">Avg conf.</div>
          </div>
          {data.per_league.map((l, i) => {
            const rate = l.rate * 100;
            const tone = rate >= 70 ? "text-ds-accent" : rate >= 55 ? "text-ds-warn" : "text-ink-secondary";
            return (
              <div
                key={l.league}
                className={`grid grid-cols-[1.6fr_1fr_1fr_1fr] items-center text-body-sm ${
                  i < data.per_league.length - 1 ? "border-b border-outline-subtle/60" : ""
                }`}
              >
                <div className="p-3 pl-4 flex items-center gap-2 min-w-0">
                  <span className="text-caption text-ink-tertiary tabular-nums font-semibold w-6">#{i + 1}</span>
                  <span aria-hidden="true">{l.flag}</span>
                  <span className="text-ink-primary font-semibold truncate">{l.name}</span>
                </div>
                <div className={`p-3 text-right font-display font-extrabold tabular-nums ${
                  l.rated === false ? "text-ink-tertiary" : tone
                }`}>
                  {/* Withhold the rate below the API's minimum sample. The
                      record still shows in the next column — 3/3 is honest,
                      "100.0%" over three picks is not. */}
                  {l.rated === false
                    ? <span className="text-caption font-normal">too few</span>
                    : `${rate.toFixed(1)}%`}
                </div>
                <div className="p-3 text-right text-ink-tertiary tabular-nums">
                  {l.correct}/{l.n}
                </div>
                <div className="p-3 text-right pr-4 text-ink-tertiary tabular-nums hidden sm:block">
                  {"avg_conf" in l && typeof l.avg_conf === "number"
                    ? `${Math.round(l.avg_conf * 100)}%`
                    : "—"}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Confidence buckets */}
      {data.per_bucket.length > 0 && (
        <section className="space-y-3">
          <SectionHeader
            title="By confidence tier"
            hint="Calibration check — do our 80% picks really hit 80%?"
          />
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {data.per_bucket.map((b) => {
              const rate = b.rate * 100;
              const cls = rate >= 70 ? "text-ds-accent border-ng-green/40 bg-ng-green/5"
                : rate >= 55 ? "text-ds-warn border-gold/40 bg-gold/5"
                : "text-ink-secondary border-outline-subtle bg-surface-base/60";
              return (
                <div key={b.label} className={`rounded-2xl border p-3 text-center ${cls} backdrop-blur-sm`}>
                  <div className="text-caption uppercase tracking-widest font-bold opacity-80">
                    {b.label}
                  </div>
                  <div className="font-display font-extrabold text-2xl tabular-nums mt-1">
                    {Math.round(rate)}%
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

      <p className="text-caption text-ink-tertiary text-center pt-2">
        {source === "backtest"
          ? "These numbers come from re-running the current model against real fixtures from the last 60 days. Live-published picks will replace backtest rows for each league as we publish them."
          : source === "live+backtest"
          ? "Live-published results shown alongside backtest fill-ins for leagues we haven't published in yet."
          : "Every row is a live pick we published before kickoff. Rehash /track-record to verify."}
      </p>
    </div>
  );
}

function HeadlineTile({ label, value, accent }: { label: string; value: string; accent: "green" | "gold" | "neutral" }) {
  const cls = accent === "green" ? "text-ds-accent"
    : accent === "gold" ? "text-ds-warn"
    : "text-ink-primary";
  return (
    <div className="rounded-2xl border border-outline-subtle bg-surface-raised/60 backdrop-blur-sm p-4 text-center">
      <div className="text-caption text-ink-tertiary uppercase tracking-widest font-semibold">
        {label}
      </div>
      <div className={`font-display text-3xl font-extrabold tabular-nums mt-1 ${cls}`}>
        {value}
      </div>
    </div>
  );
}
