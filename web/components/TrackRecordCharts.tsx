"use client";

import { useMemo } from "react";
import type { TimeSeriesPoint } from "@/lib/trackRecord";

/**
 * Rolling hit-rate chart for /track-record. P&L is deliberately not rendered:
 * the published ledger lacks complete historical bookmaker prices, so fair
 * odds cannot support a claim about achieved returns.
 */

export function TrackRecordCharts({ points }: { points: TimeSeriesPoint[] }) {
  if (points.length === 0) {
    return (
      <div className="card p-8 text-center text-ink-tertiary">
        Not enough scored picks to plot yet. Check back next matchday.
      </div>
    );
  }
  return (
    <div>
      <RollingHitRateChart points={points} />
    </div>
  );
}

function RollingHitRateChart({ points }: { points: TimeSeriesPoint[] }) {
  const dims = { w: 640, h: 220, pad: 32 };

  const bars = useMemo(() => {
    const stepX = (dims.w - dims.pad * 2) / points.length;
    const barW = Math.max(1, stepX * 0.7);
    return points.map((p, i) => {
      const height = p.hit_rate_rolling * (dims.h - dims.pad * 2);
      const x = dims.pad + stepX * i + (stepX - barW) / 2;
      const y = dims.h - dims.pad - height;
      const colour =
        p.hit_rate_rolling >= 0.6 ? "#00A19B"
      : p.hit_rate_rolling >= 0.5 ? "#F0C34A"
      :                              "#E5484D";
      return { x, y, w: barW, h: height, colour };
    });
  }, [points]);

  const avg = points.length > 0
    ? points.reduce((sum, p) => sum + p.hit_rate_rolling, 0) / points.length
    : 0;
  const latest = points[points.length - 1]?.hit_rate_rolling ?? 0;

  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between mb-3">
        <div>
          <div className="text-caption text-ink-tertiary uppercase tracking-widest">
            Rolling hit rate <span className="text-ink-secondary">(20-pick window)</span>
          </div>
          <div className="font-display font-bold text-h2 tabular-nums text-ink-primary">
            {Math.round(latest * 100)}%
          </div>
        </div>
        <div className="text-caption text-ink-tertiary text-right">
          Average across sample: <span className="font-semibold text-ink-secondary">{Math.round(avg * 100)}%</span>
          <br />
          Green ≥ 60% · Amber 50-60% · Red &lt; 50%
        </div>
      </div>

      <svg viewBox={`0 0 ${dims.w} ${dims.h}`} className="w-full h-auto" preserveAspectRatio="none">
        {/* Reference lines at 50% and 60% */}
        {[0.5, 0.6].map((y) => {
          const py = dims.h - dims.pad - y * (dims.h - dims.pad * 2);
          return (
            <line
              key={y} x1={dims.pad} x2={dims.w - dims.pad}
              y1={py} y2={py}
              stroke="currentColor" className="text-outline-subtle"
              strokeWidth="1" strokeDasharray="3 4"
            />
          );
        })}
        {bars.map((b, i) => (
          <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill={b.colour} rx="1"
                className="motion-grow"
                style={{
                  transformOrigin: `center ${b.y + b.h}px`,
                  animationDelay: `calc(var(--motion-stagger) * ${Math.min(i, 8)})`,
                }} />
        ))}
      </svg>

      <div className="flex justify-between text-caption text-ink-tertiary mt-2">
        <span>Older</span>
        <span>Recent →</span>
      </div>
    </div>
  );
}
