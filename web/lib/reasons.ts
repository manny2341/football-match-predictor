/**
 * Client-side reason enrichment for picks.
 *
 * The Python pipeline emits terse boilerplate reasons ("Covers 2 of 3 outcomes").
 * Bettors want to see WHY the model likes this — expected score, market maths,
 * value against the book, confidence tier. This module derives 3–4 richer
 * reasons from the fields already present on a Pick, so the UI can show
 * insightful analysis without regenerating the data.
 */

import type { Pick } from "@/lib/api";

export interface EnrichedReason {
  icon: string;
  text: string;
}

export function deriveReasons(p: Pick): EnrichedReason[] {
  const out: EnrichedReason[] = [];
  const pct = Math.round(p.pick_prob * 100);
  const exp = p.expected_score;
  const totalGoals = (exp?.home ?? 0) + (exp?.away ?? 0);
  const scoreLine = exp ? `${exp.home}–${exp.away}` : null;
  const market = (p.market || "").toLowerCase();
  const selection = p.selection || p.pick_team;

  // 1. Confidence band — always first.
  const tier =
    pct >= 80 ? { label: "high",      note: "a strong model signal, but still uncertain" }
    : pct >= 65 ? { label: "medium",  note: "cleared the medium-confidence threshold" }
    : pct >= 50 ? { label: "moderate", note: "above even probability, not a guarantee" }
    :             { label: "low",      note: "the model rates this outcome below 50%" };
  out.push({
    icon: "🎯",
    text: `Model probability ${pct}% — ${tier.label} confidence. ${tier.note}.`,
  });

  // 2. Expected score / goal maths.
  if (scoreLine) {
    if (market.includes("over") || market.includes("under")) {
      const threshold = matchThreshold(market);
      if (threshold != null) {
        const gap = (totalGoals - threshold).toFixed(1);
        const side = totalGoals >= threshold ? "above" : "below";
        out.push({
          icon: "⚽",
          text: `Expected total: ${totalGoals.toFixed(1)} goals — ${Math.abs(+gap)} ${side} the ${threshold} line the pick sits on.`,
        });
      } else {
        out.push({
          icon: "⚽",
          text: `Expected score line: ${p.home} ${scoreLine} ${p.away} (${totalGoals.toFixed(1)} total goals).`,
        });
      }
    } else if (market.includes("btts") || market.includes("both teams")) {
      const bothScore = exp.home >= 1 && exp.away >= 1;
      out.push({
        icon: "⚽",
        text: bothScore
          ? `Expected score ${p.home} ${scoreLine} ${p.away} — both sides projected to net at least once.`
          : `Expected score ${p.home} ${scoreLine} ${p.away} — one side projected to keep the sheet.`,
      });
    } else if (market.includes("double chance") || market.includes("1x") || market.includes("x2")) {
      out.push({
        icon: "🛡️",
        text: `Double chance covers two of the three match results. Model expected score: ${scoreLine}.`,
      });
    } else if (market.includes("handicap")) {
      out.push({
        icon: "⚖️",
        text: `Expected margin implied by score ${scoreLine} matches the handicap line comfortably.`,
      });
    } else {
      // Plain 1X2
      const homeStr = `${p.home} ${exp.home}`;
      const awayStr = `${exp.away} ${p.away}`;
      out.push({
        icon: "⚽",
        text: `Model's expected score: ${homeStr}–${awayStr}. ${
          exp.home > exp.away
            ? `${p.home} projected to control the goal count.`
            : exp.away > exp.home
              ? `${p.away} projected to edge it.`
              : `Tight game — margins fine.`
        }`,
      });
    }
  }

  // 3. Value vs book (or fair-odds framing when no book line exists).
  if (p.book_odds != null && p.book_odds > 0) {
    const impliedBook = 1 / p.book_odds;
    const edgePct = ((p.pick_prob - impliedBook) * 100).toFixed(1);
    const isValue = +edgePct > 0;
    out.push({
      icon: "💰",
      text: isValue
        ? `Bookmaker prices this at ${p.book_odds.toFixed(2)} (implied ${(impliedBook * 100).toFixed(0)}%). Model rates it ${pct}% — a ${edgePct}% edge on paper.`
        : `Bookmaker offers ${p.book_odds.toFixed(2)}. Its implied probability is ${(impliedBook * 100).toFixed(0)}%, which is not below the model's ${pct}% estimate.`,
    });
  } else {
    out.push({
      icon: "💰",
      text: `Model-implied fair price: ${p.fair_odds.toFixed(2)} (1 ÷ displayed probability). This is not a bookmaker quote.`,
    });
  }

  // 4. Market-specific closing note (only for interesting markets).
  if (market.includes("btts")) {
    out.push({
      icon: "🥅",
      text: `BTTS needs both teams to score; a clean sheet for either side loses the selection.`,
    });
  } else if (market.includes("over") && !market.includes("under")) {
    out.push({
      icon: "🔥",
      text: `An over selection needs the total score to clear the stated goal line; the expected-total estimate above is the relevant model signal.`,
    });
  } else if (market.includes("double chance")) {
    out.push({
      icon: "🛡️",
      text: `Two-way cover reduces the selection to one losing match result, but does not remove that risk.`,
    });
  } else if (market.includes("handicap") || market.includes("asian")) {
    out.push({
      icon: "⚖️",
      text: `The handicap changes the score used to settle this selection; the displayed line is part of the result.`,
    });
  } else if (market === "" || market.includes("1x2") || market.includes("match result")) {
    out.push({
      icon: "📊",
      text: `Straight ${selection.toLowerCase()} selection: only that one match result wins; a draw or the opposing result loses.`,
    });
  }

  // Cap at 4 reasons — keep the card readable.
  return out.slice(0, 4);
}

// Extract the numeric threshold from a market string like "Over/Under 2.5"
function matchThreshold(market: string): number | null {
  const m = market.match(/(\d+\.?\d*)/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return Number.isFinite(v) ? v : null;
}
