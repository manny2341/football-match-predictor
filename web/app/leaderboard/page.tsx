"use client";

import { useEffect, useState } from "react";
import { api, type Leaderboard } from "@/lib/api";

export default function LeaderboardPage() {
  const [data, setData] = useState<Leaderboard | null>(null);

  useEffect(() => { api.leaderboard().then(setData).catch(() => {}); }, []);

  if (!data) return <div className="p-8 text-neutral-500">Loading…</div>;
  if (data.total === 0)
    return (
      <div className="p-8">
        <h1 className="text-3xl font-bold mb-2">🏆 Leaderboard</h1>
        <p className="text-neutral-400">
          No scored picks yet — leaderboard fills up once the 2026/27 season starts.
        </p>
      </div>
    );

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <h1 className="text-3xl font-bold mb-1">🏆 Leaderboard</h1>
      <p className="text-neutral-400 text-sm mb-6">
        Every scored pick. Live picks join automatically once matches finish.
      </p>

      <div className="grid md:grid-cols-3 gap-3 mb-8">
        <div className="card p-4 text-center">
          <div className="text-neutral-500 text-xs">Total picks</div>
          <div className="text-3xl font-bold">{data.total}</div>
        </div>
        <div className="card p-4 text-center">
          <div className="text-neutral-500 text-xs">Correct</div>
          <div className="text-3xl font-bold text-ng-green-light">{data.correct}</div>
        </div>
        <div className="card p-4 text-center">
          <div className="text-neutral-500 text-xs">Hit rate</div>
          <div className="text-3xl font-bold text-gold">{Math.round(data.rate * 100)}%</div>
        </div>
      </div>

      <h2 className="text-xl font-semibold mb-2">Per-league hit rate</h2>
      <div className="card overflow-hidden mb-8">
        <table className="w-full text-sm">
          <thead className="bg-bg-dark border-b border-bg-border">
            <tr className="text-left text-neutral-500">
              <th className="p-3">League</th>
              <th className="p-3 text-right">Hit %</th>
              <th className="p-3 text-right">Picks</th>
            </tr>
          </thead>
          <tbody>
            {data.per_league.map((l) => (
              <tr key={l.league} className="border-t border-bg-border">
                <td className="p-3">{l.flag} {l.name}</td>
                <td className="p-3 text-right font-semibold">{(l.rate * 100).toFixed(1)}%</td>
                <td className="p-3 text-right text-neutral-500">{l.correct}/{l.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="text-xl font-semibold mb-2">By confidence tier</h2>
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {data.per_bucket.map((b) => (
          <div key={b.label} className="card p-4 text-center">
            <div className="text-neutral-500 text-xs">{b.label}</div>
            <div className="text-xl font-bold my-1">{Math.round(b.rate * 100)}%</div>
            <div className="text-xs text-neutral-500">{b.correct}/{b.n}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
