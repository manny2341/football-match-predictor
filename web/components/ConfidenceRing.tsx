/**
 * Circular confidence gauge — stroke arc, centre label.
 * Colour scales green (high) → gold (mid) → grey (low).
 */
export function ConfidenceRing({
  value,             // 0..1
  size = 64,
  stroke = 6,
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(1, value));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = c * clamped;

  const colour =
    clamped >= 0.65 ? "#2FCC7F" :
    clamped >= 0.45 ? "#F0C34A" :
                      "#676C74";

  const pct = Math.round(clamped * 100);

  return (
    <div
      className="relative inline-grid place-items-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={label ? `${label} ${pct}%` : `${pct}% confidence`}
    >
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#232830"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={colour}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          // Tokenised so reduced-motion applies; 600ms was also the slowest
          // thing in the UI by 3x.
          style={{ transition: "stroke-dasharray var(--motion-slow) var(--ease)" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">
        <span
          className="font-display font-bold tabular-nums"
          style={{ fontSize: Math.max(11, size * 0.28), color: colour }}
        >
          {pct}%
        </span>
      </div>
    </div>
  );
}
