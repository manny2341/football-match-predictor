export interface FixturePickIdentity {
  fixture_id: string;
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

/**
 * Group already-authorized prediction rows for display without deleting,
 * deduplicating, averaging or otherwise rewriting any row.
 */
export function groupPicksByFixture<T extends FixturePickIdentity>(picks: T[]): FixturePickGroup<T>[] {
  const groups = new Map<string, FixturePickGroup<T>>();

  for (const pick of picks) {
    const mapKey = pick.fixture_id;
    const existing = groups.get(mapKey);
    if (existing) {
      existing.picks.push(pick);
      continue;
    }
    groups.set(mapKey, {
      fixtureId: pick.fixture_id,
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
