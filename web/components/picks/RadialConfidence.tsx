"use client";

import { confidenceBand } from "@/lib/trackRecord";

interface Props {
  value: number;   // 0..1
  size?: number;
  stroke?: number;
  showLabel?: boolean;
}

/**
 * Modern radial confidence indicator — replaces the older ring with a
 * two-tone donut where the accent stroke length + colour both encode
 * confidence. Text at the centre reinforces the number.
 */
export function RadialConfidence({ value, size = 68, stroke = 7, showLabel = false }: Props) {
  const pct = Math.max(0, Math.min(1, value));
  const band = confidenceBand(pct);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = circumference * pct;
  const gap = circumference - dash;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-label={`Estimated chance ${Math.round(pct * 100)}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2} cy={size / 2} r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-outline-subtle"
        />
        <circle
          cx={size / 2} cy={size / 2} r={radius}
          fill="none"
          stroke={band.ring}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${gap}`}
          style={{ transition: "stroke-dasharray 500ms ease-out" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className={`font-display font-extrabold tabular-nums leading-none ${band.fg}`}
             style={{ fontSize: Math.max(11, Math.round(size * 0.28)) }}>
          {Math.round(pct * 100)}
          <span className="text-[0.6em] opacity-70">%</span>
        </div>
        {showLabel && (
          <div className={`text-[8px] font-bold uppercase tracking-widest ${band.fg} mt-0.5`}>
            {band.label}
          </div>
        )}
      </div>
    </div>
  );
}
