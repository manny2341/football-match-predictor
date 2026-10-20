export interface SharePickIdentity {
  i?: string;
  k?: string;
  h: string;
  a: string;
  l: string;
  m: string;
  s: string;
  p: number;
  o: number;
  b?: number;
  d?: string;
}

/** Parse API fixture dates as UTC, including timezone-naive timestamps. */
export function canonicalShareDate(value: string): string {
  const trimmed = value.trim();
  const hasTimezone = /(Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const canonicalInput = dateOnly
    ? `${trimmed}T00:00:00Z`
    : hasTimezone ? trimmed : `${trimmed}Z`;
  const parsed = new Date(canonicalInput);
  if (Number.isNaN(parsed.getTime())) throw new RangeError("Invalid fixture date");
  return parsed.toISOString();
}

/**
 * Locate the same published ledger selection without treating mutable display
 * values as its identity. The API remains the source of the signed payload;
 * this only decides which server row the client is referring to.
 */
export function matchesPublishedPick(
  candidate: SharePickIdentity,
  source: SharePickIdentity,
): boolean {
  const sameTeamsAndLeague = candidate.h === source.h
    && candidate.a === source.a
    && candidate.l === source.l;
  if (!sameTeamsAndLeague) return false;

  // New tokens carry the public fixture ID and raw, gradable pick label.
  // Confidence and odds can be reformatted or refreshed without changing
  // which accountable ledger row this is.
  if (candidate.i && source.i && candidate.k && source.k) {
    return candidate.i === source.i && candidate.k === source.k;
  }

  if (candidate.d !== source.d) return false;

  // A legacy row may not have a fixture ID, but the raw pick label plus the
  // complete fixture identity still identifies its ledger selection.
  if (candidate.k && source.k) return candidate.k === source.k;

  // Keep the old strict comparison for already-open browser tabs whose token
  // predates the identity fields. A refresh upgrades them to the stable path.
  return candidate.m === source.m
    && candidate.s === source.s
    && candidate.p === source.p
    && candidate.o === source.o
    && candidate.b === source.b;
}
