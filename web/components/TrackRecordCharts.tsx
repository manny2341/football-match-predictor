"use client";

import { useMemo } from "react";
import type { TimeSeriesPoint } from "@/lib/trackRecord";

/**
 * Two SVG charts for /track-record. Dependency-free — building lines by hand
 * keeps the bundle small and lets us style with the theme tokens.
 *
 *   1. Cumulative P&L over time (green line if net positive, red if negative)
 *   2. Rolling 20-match hit rate as a mini bar chart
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
    <div className="grid md:grid-cols-2 gap-4">
      <CumulativePnLChart points={points} />
      <RollingHitRateChart points={points} />
    </div>
  );
}

function CumulativePnLChart({ points }: { points: TimeSeriesPoint[] }) {
  const dims = { w: 640, h: 220, pad: 32 };

  const { pathD, zeroPathD, area, minVal, maxVal, dates } = useMemo(() => {
    const values = points.map((p) => p.roi_cumulative);
    const minV = Math.min(0, ...values);
    const maxV = Math.max(0, ...values);
    const range = maxV - minV || 1;
    const stepX = (dims.w - dims.pad * 2) / Math.max(1, points.length - 1);
    const yFor = (v: number) => dims.h - dims.pad - ((v - minV) / range) * (dims.h - dims.pad * 2);

    const parts: string[] = [];
    points.forEach((p, i) => {
      const x = dims.pad + stepX * i;
      const y = yFor(p.roi_cumulative);
      parts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
    });

    const firstX = dims.pad;
    const lastX  = dims.pad + stepX * (points.length - 1);
    const baseY  = yFor(0);
    const areaParts = [
      `M ${firstX} ${baseY}`,
      ...points.map((p, i) => `L ${(dims.pad + stepX * i).toFixed(1)} ${yFor(p.roi_cumulative).toFixed(1)}`),
      `L ${lastX} ${baseY}`,
      "Z",
    ];

    const firstDate = points[0]?.date;
    const lastDate  = points[points.length - 1]?.date;

    return {
      pathD:     parts.join(" "),
      zeroPathD: `M ${dims.pad} ${baseY.toFixed(1)} L ${(dims.pad + stepX * (points.length - 1)).toFixed(1)} ${baseY.toFixed(1)}`,
      area:      areaParts.join(" "),
      minVal:    minV,
      maxVal:    maxV,
      dates:     { first: firstDate, last: lastDate },
    };
  }, [points]);

  const finalPnl = points[points.length - 1]?.roi_cumulative ?? 0;
  const positive = finalPnl >= 0;
  const stroke = positive ? "#2FCC7F" : "#E5484D";

  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between mb-3">
        <div>
          <div className="text-caption text-ink-tertiary uppercase tracking-widest">Cumulative P&L</div>
          <div className={`font-display font-bold text-h2 tabular-nums ${positive ? "text-success" : "text-danger"}`}>
            {positive ? "+" : ""}{finalPnl.toFixed(2)}u
          </div>
        </div>
        <div className="text-caption text-ink-tertiary text-right">
          Over {points.length} scored picks<br />
          Peak {maxVal.toFixed(1)}u · trough {minVal.toFixed(1)}u
        </div>
      </div>

      <svg viewBox={`0 0 ${dims.w} ${dims.h}`} className="w-full h-auto" preserveAspectRatio="none">
        <defs>
          <linearGradient id="pnl-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={stroke} stopOpacity="0.35" />
            <stop offset="1" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area}     fill="url(#pnl-fill)" />
        <path d={zeroPathD} stroke="currentColor" className="text-outline-strong" strokeWidth="1" strokeDasharray="4 4" />
        {/* pathLength="1" normalises the dash maths so one keyframe draws any
            path regardless of its real length — no JS measurement needed. */}
        <path d={pathD} pathLength={1} className="motion-draw"
              fill="none" stroke={stroke} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </svg>

      <div className="flex justify-between text-caption text-ink-tertiary mt-2">
        <span>{dates.first || ""}</span>
        <span>{dates.last || ""}</span>
      </div>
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
        p.hit_rate_rolling >= 0.6 ? "#2FCC7F"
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
