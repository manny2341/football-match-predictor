"use client";

import { useEffect, useMemo, useState } from "react";
import { api, type Pick } from "@/lib/api";
import {
  computeMetrics, computeSeries, filterByWindow, computeCommitmentHash, fmtHash,
} from "@/lib/trackRecord";
import { TrackRecordCharts } from "@/components/TrackRecordCharts";

export default function TrackRecordPage() {
  const [scoredPicks, setScoredPicks] = useState<Pick[]>([]);
  const [upcomingPicks, setUpcomingPicks] = useState<Pick[]>([]);
  const [commitmentHash, setCommitmentHash] = useState<string>("");
  const [filter, setFilter] = useState<"all" | "wins" | "losses">("all");
  const [leagueFilter, setLeagueFilter] = useState<string>("all");

  useEffect(() => {
    api.picks({ mode: "backtest", n: 100 }).then((r) => setScoredPicks(r.picks)).catch(() => {});
    api.picks({ mode: "upcoming", n: 15 }).then(async (r) => {
      setUpcomingPicks(r.picks);
      setCommitmentHash(await computeCommitmentHash(r.picks));
    }).catch(() => {});
  }, []);

  const all = useMemo(() => computeMetrics(scoredPicks), [scoredPicks]);
  const last7 = useMemo(() => computeMetrics(filterByWindow(scoredPicks, 7)),  [scoredPicks]);
  const last30 = useMemo(() => computeMetrics(filterByWindow(scoredPicks, 30)), [scoredPicks]);
  const last90 = useMemo(() => computeMetrics(filterByWindow(scoredPicks, 90)), [scoredPicks]);
  const series = useMemo(() => computeSeries(scoredPicks), [scoredPicks]);

  const leagues = Array.from(new Set(scoredPicks.map((p) => p.league))).sort();

  const displayed = scoredPicks
    .filter((p) => filter === "all"
      ? true
      : filter === "wins" ? p.correct : !p.correct)
    .filter((p) => leagueFilter === "all" || p.league === leagueFilter)
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

  const now = new Date();
  const commitmentDateStr = now.toISOString().slice(0, 10);
  const commitmentTimeStr = now.toISOString().slice(0, 19).replace("T", " ") + " UTC";

  return (
    <div className="max-w-5xl mx-auto px-4 py-8 space-y-10">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold">🔍 Track record — nothing hidden</h1>
        <p className="text-neutral-400 mt-2 max-w-3xl">
          Every pick we've published, with its actual outcome. Wins <b>and</b> losses.
          Numbers refresh as new matches finish. Below you can verify tomorrow's
          picks are committed to <b>before</b> kickoff.
        </p>
      </div>

      {/* Headline metric */}
      <section className="grid md:grid-cols-4 gap-4">
        <BigMetric
          label="Hit rate (all time)"
          value={`${(all.hit_rate * 100).toFixed(1)}%`}
          sub={`${all.hits} of ${all.total} correct`}
          highlight
        />
        <BigMetric
          label="Total P&L"
          value={`${all.total_units >= 0 ? "+" : ""}${all.total_units.toFixed(2)}u`}
          sub={`ROI ${(all.roi_per_bet * 100).toFixed(1)}% per bet`}
          highlight={all.total_units > 0}
          negative={all.total_units < 0}
        />
        <BigMetric
          label="Current streak"
          value={all.current_streak
            ? `${all.current_streak.length}${all.current_streak.type}`
            : "—"}
          sub={all.current_streak?.type === "W" ? "consecutive wins" : "consecutive losses"}
          highlight={all.current_streak?.type === "W"}
        />
        <BigMetric
          label="Average odds"
          value={all.avg_odds ? all.avg_odds.toFixed(2) : "—"}
          sub={`Best streak: ${all.best_win_streak}W · worst: ${all.worst_loss_streak}L`}
        />
      </section>

      {/* Historical performance charts */}
      <section>
        <h2 className="text-xl font-semibold mb-3">Historical performance</h2>
        <TrackRecordCharts points={series} />
      </section>

      {/* Rolling windows */}
      <section>
        <h2 className="text-xl font-semibold mb-3">Rolling hit rate — time windows</h2>
        <div className="grid md:grid-cols-3 gap-4">
          <WindowCard label="Last 7 days"  m={last7} />
          <WindowCard label="Last 30 days" m={last30} />
          <WindowCard label="Last 90 days" m={last90} />
        </div>
      </section>

      {/* Guarantee */}
      <section className="bg-ng-green/10 border border-ng-green/40 rounded-lg p-6">
        <div className="flex items-center gap-2">
          <span className="text-2xl">🛡</span>
          <div className="font-bold text-ng-green-light">Silver+ guarantee</div>
        </div>
        <p className="text-neutral-300 text-sm mt-2">
          If our verified hit rate drops below <b>55%</b> in any calendar month,
          all Silver, Gold and Diamond subscribers get the following week free —
          no ticket, no questions. This page is the source of truth for that number.
        </p>
      </section>

      {/* Commitment hash */}
      <section>
        <h2 className="text-xl font-semibold mb-1">🔒 Tomorrow's picks — commitment proof</h2>
        <p className="text-neutral-400 text-sm mb-4 max-w-3xl">
          We publish the SHA-256 hash of tomorrow's slate <b>before any of the matches kick off</b>.
          Once the games have finished, we reveal the exact picks. Anyone can rehash the
          revealed picks and confirm we didn't cherry-pick winners after the fact.
        </p>
        <div className="card p-6 space-y-4">
          <div>
            <div className="text-xs text-neutral-500 uppercase tracking-widest mb-1">
              Committed at
            </div>
            <div className="font-mono text-sm">{commitmentTimeStr}</div>
          </div>
          <div>
            <div className="text-xs text-neutral-500 uppercase tracking-widest mb-1">
              Slate for {commitmentDateStr} + upcoming
            </div>
            <div className="font-mono text-xs break-all text-ng-green-light">
              {commitmentHash || "computing…"}
            </div>
            <div className="text-neutral-500 text-xs mt-2">
              Covers {upcomingPicks.length} picks. Anyone can verify by
              downloading the revealed picks JSON and running SHA-256 over the
              same fields.
            </div>
          </div>
          <details className="text-neutral-400 text-xs">
            <summary className="cursor-pointer hover:text-white">
              How to verify (click)
            </summary>
            <pre className="mt-3 p-3 bg-bg-dark rounded overflow-auto text-[11px] leading-relaxed">
{`# 1. Grab the picks JSON we publish once matches finish
curl https://bankerai.ng/data/picks-upcoming.json -o picks.json

# 2. Recompute the commitment hash (Python)
python3 -c "
import hashlib, json
with open('picks.json') as f: picks = json.load(f)
rows = [f\\"{p['date']}|{p['league']}|{p['home']}|{p['away']}|{p['pick_team']}|{p['pick_prob']:.4f}|{p['fair_odds']:.2f}\\"
        for p in picks]
print(hashlib.sha256(('\\n'.join(rows)).encode()).hexdigest())
"

# 3. Compare with the hash shown above ↑`}
            </pre>
          </details>
        </div>
      </section>

      {/* Full history */}
      <section>
        <div className="flex flex-wrap items-center justify-between mb-3 gap-3">
          <h2 className="text-xl font-semibold">Every pick, ever</h2>
          <div className="flex gap-2">
            <select
              className="bg-bg-dark border border-bg-border rounded px-2 py-1 text-sm"
              value={leagueFilter}
              onChange={(e) => setLeagueFilter(e.target.value)}
            >
              <option value="all">All leagues</option>
              {leagues.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
            <div className="flex bg-bg-card border border-bg-border rounded overflow-hidden text-sm">
              {(["all", "wins", "losses"] as const).map((f) => (
                <button key={f}
                  onClick={() => setFilter(f)}
                  className={`px-3 py-1 ${filter === f ? "bg-ng-green text-white" : "text-neutral-400"}`}>
                  {f}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-bg-dark border-b border-bg-border">
              <tr className="text-left text-neutral-500">
                <th className="p-3">Date</th>
                <th className="p-3">Match</th>
                <th className="p-3">Pick</th>
                <th className="p-3 text-right">Prob</th>
                <th className="p-3 text-right">Odds</th>
                <th className="p-3">Actual</th>
                <th className="p-3 text-center">Result</th>
              </tr>
            </thead>
            <tbody>
              {displayed.slice(0, 100).map((p, i) => (
                <tr key={`${p.date}-${p.home}-${i}`} className="border-t border-bg-border">
                  <td className="p-3 text-neutral-500">
                    {p.date ? new Date(p.date).toISOString().slice(0, 10) : "—"}
                  </td>
                  <td className="p-3">{p.flag} {p.home} vs {p.away}</td>
                  <td className="p-3 font-semibold">{p.pick_team}</td>
                  <td className="p-3 text-right">{Math.round(p.pick_prob * 100)}%</td>
                  <td className="p-3 text-right">{p.fair_odds}</td>
                  <td className="p-3 font-mono text-neutral-400">
                    {p.actual_score ? `${p.actual_score.home}–${p.actual_score.away}` : "—"}
                  </td>
                  <td className="p-3 text-center">{p.correct ? "✅" : "❌"}</td>
                </tr>
              ))}
              {displayed.length === 0 && (
                <tr><td colSpan={7} className="p-6 text-center text-neutral-500">
                  No picks match this filter.
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {displayed.length > 100 && (
          <div className="text-neutral-500 text-xs mt-2 text-right">
            Showing first 100 of {displayed.length}. Full archive downloadable at{" "}
            <a className="text-ng-green-light" href="/data/picks-backtest.json">
              /data/picks-backtest.json
            </a>
          </div>
        )}
      </section>
    </div>
  );
}

function BigMetric({
  label, value, sub, highlight, negative,
}: { label: string; value: string; sub?: string; highlight?: boolean; negative?: boolean }) {
  const color = highlight ? "text-gold"
    : negative ? "text-red-400"
    : "text-white";
  return (
    <div className="card p-4">
      <div className="text-neutral-500 text-xs uppercase tracking-wider">{label}</div>
      <div className={`text-3xl font-extrabold mt-1 ${color}`}>{value}</div>
      {sub && <div className="text-neutral-500 text-xs mt-1">{sub}</div>}
    </div>
  );
}

function WindowCard({ label, m }: { label: string; m: ReturnType<typeof computeMetrics> }) {
  const hitPct = (m.hit_rate * 100).toFixed(1);
  return (
    <div className="card p-4">
      <div className="text-neutral-500 text-xs uppercase tracking-wider">{label}</div>
      <div className="flex items-baseline gap-3 mt-1">
        <div className="text-2xl font-bold">{hitPct}%</div>
        <div className="text-neutral-500 text-sm">{m.hits}/{m.total}</div>
      </div>
      <div className="text-xs mt-2">
        <span className={m.total_units >= 0 ? "text-ng-green-light" : "text-red-400"}>
          {m.total_units >= 0 ? "+" : ""}{m.total_units.toFixed(2)}u
        </span>
        <span className="text-neutral-500"> · ROI {(m.roi_per_bet * 100).toFixed(1)}%</span>
      </div>
    </div>
  );
}
