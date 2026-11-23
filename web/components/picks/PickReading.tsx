/**
 * A pick's two numbers, read out in plain words.
 *
 * Readers took "72%" as a promise and backed picks at any price. The two
 * things a percentage and a fair price actually say are how often a pick
 * like this loses, and the shortest odds at which backing it pays over time
 * (fair odds = 1 / probability, so a price below it pays less than the
 * chance is worth). Stated as arithmetic, conditioned on the model's chance
 * being right: information, not advice. Owner, 23 Nov 2026.
 *
 * Pure render, no hooks, so server pages can use it too.
 */
export function PickReading({
  probability,
  fairOdds,
  compact = false,
  className = "",
}: {
  probability: number;
  fairOdds: number | null | undefined;
  /** One short line for dense lists. */
  compact?: boolean;
  className?: string;
}) {
  if (!(probability > 0 && probability < 1)) return null;
  const wins = Math.round(probability * 10);
  const losses = 10 - wins;
  const price = typeof fairOdds === "number" && fairOdds > 1 ? fairOdds.toFixed(2) : null;

  if (compact) {
    return (
      <p className={`text-caption leading-relaxed text-ink-tertiary ${className}`}>
        About {wins} in 10 like this win{price ? <>; good price: odds above <b className="font-semibold text-ink-secondary">{price}</b></> : null}.
      </p>
    );
  }
  return (
    <p className={`text-caption leading-relaxed text-ink-secondary ${className}`}>
      <b className="font-semibold text-ink-primary">How to read this:</b>{" "}
      about {wins} in 10 picks like this win and {losses} lose.
      {price ? (
        <>
          {" "}It only pays off over time at bookmaker odds above{" "}
          <b className="font-semibold text-ink-primary">{price}</b>, if the model&apos;s chance is right.
          Shorter odds pay less than the chance is worth.
        </>
      ) : null}
    </p>
  );
}
