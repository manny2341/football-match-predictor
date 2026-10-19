export interface FixturePickIdentity {
  fixture_id?: string;
  league: string;
  date: string | null;
  home: string;
  away: string;
}

export interface FixturePickGroup<T extends FixturePickIdentity> {
  /** Public, presentation-safe ID. It is not a ledger-row ID. */
  fixtureId: string;
  /** Every entitled prediction row for this fixture, in its existing order. */
  picks: T[];
}

export interface PredictionDisplayAudit {
  duplicateRows: number;
  conflictingMarkets: string[];
}

function canonicalFixtureKey(pick: FixturePickIdentity): string {
  return JSON.stringify([
    pick.league.trim().toLocaleLowerCase("en"),
    (pick.date || "").trim(),
    pick.home.trim().toLocaleLowerCase("en"),
    pick.away.trim().toLocaleLowerCase("en"),
  ]);
}

/** Small deterministic fallback for cached/legacy payloads without fixture_id.
 * Grouping still uses the full canonical key, so a hash collision can never
 * merge two matches; the hash is only the short ID displayed to the reader. */
function fallbackFixtureId(key: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let i = 0; i < key.length; i += 1) {
    const code = key.charCodeAt(i);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  const hex = (value: number) => (value >>> 0).toString(16).padStart(8, "0");
  return `fx_${hex(first)}${hex(second)}`;
}

/**
 * Group already-authorized prediction rows for display without deleting,
 * deduplicating, averaging or otherwise rewriting any row.
 */
export function groupPicksByFixture<T extends FixturePickIdentity>(picks: T[]): FixturePickGroup<T>[] {
  const groups = new Map<string, FixturePickGroup<T>>();

  for (const pick of picks) {
    const canonical = canonicalFixtureKey(pick);
    // Prefer the server-issued identity. The canonical fallback keeps older
    // payloads working during a web-before-API rollout.
    // Include the full identity even when an ID exists. A malformed or
    // colliding provider ID must not merge two visibly different fixtures.
    const mapKey = JSON.stringify([pick.fixture_id?.trim() || "", canonical]);
    const existing = groups.get(mapKey);
    if (existing) {
      existing.picks.push(pick);
      continue;
    }
    groups.set(mapKey, {
      fixtureId: pick.fixture_id?.trim() || fallbackFixtureId(canonical),
      picks: [pick],
    });
  }

  return [...groups.values()];
}

/** Detect display anomalies without removing the accountable rows. */
export function auditGroupedPredictions(
  picks: Array<{ market?: string; pick_label?: string; selection?: string }>,
): PredictionDisplayAudit {
  const seen = new Set<string>();
  const selectionsByMarket = new Map<string, Set<string>>();
  const marketLabels = new Map<string, string>();
  let duplicateRows = 0;

  for (const pick of picks) {
    const marketLabel = (pick.market || "Unknown market").trim();
    const marketKey = marketLabel.toLocaleLowerCase("en");
    const selectionKey = `${(pick.pick_label || "").trim().toLocaleUpperCase("en")}|${(pick.selection || "").trim().toLocaleLowerCase("en")}`;
    const exactKey = `${marketKey}|${selectionKey}`;
    if (seen.has(exactKey)) duplicateRows += 1;
    seen.add(exactKey);
    marketLabels.set(marketKey, marketLabel);
    const selections = selectionsByMarket.get(marketKey) || new Set<string>();
    selections.add(selectionKey);
    selectionsByMarket.set(marketKey, selections);
  }

  return {
    duplicateRows,
    conflictingMarkets: [...selectionsByMarket.entries()]
      .filter(([, selections]) => selections.size > 1)
      .map(([market]) => marketLabels.get(market) || market),
  };
}
