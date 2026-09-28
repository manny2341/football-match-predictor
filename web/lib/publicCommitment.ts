import { FREE_PICKS_PER_DAY } from "@/lib/tiers";

export interface PublicCommitmentPick {
  date: string;
  league: string;
  home: string;
  away: string;
  pick_team: string;
  pick_prob: number;
  fair_odds: number;
}

export interface PublicCommitment {
  schema_version: "bankerai-public-slate-v1";
  computed_at: string;
  slate_for: string;
  scope: "anonymous_upcoming";
  hash_algorithm: "SHA-256";
  commitment: string;
  pick_count: number;
  picks: PublicCommitmentPick[];
  canonical_rows: string[];
}

export function isPublicCommitment(value: unknown): value is PublicCommitment {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<PublicCommitment>;
  if (
    item.schema_version !== "bankerai-public-slate-v1"
    || item.scope !== "anonymous_upcoming"
    || item.hash_algorithm !== "SHA-256"
    || typeof item.computed_at !== "string"
    || typeof item.slate_for !== "string"
    || typeof item.commitment !== "string"
    || !/^[a-f0-9]{64}$/.test(item.commitment)
    || !Number.isInteger(item.pick_count)
    || (item.pick_count ?? -1) < 0
    || (item.pick_count ?? FREE_PICKS_PER_DAY + 1) > FREE_PICKS_PER_DAY
    || !Array.isArray(item.picks)
    || !Array.isArray(item.canonical_rows)
    || item.picks.length !== item.pick_count
    || item.canonical_rows.length !== item.pick_count
    || item.canonical_rows.some((row) => typeof row !== "string")
  ) return false;

  return item.picks.every((pick) => (
    pick
    && typeof pick.date === "string"
    && typeof pick.league === "string"
    && typeof pick.home === "string"
    && typeof pick.away === "string"
    && typeof pick.pick_team === "string"
    && Number.isFinite(pick.pick_prob)
    && Number.isFinite(pick.fair_odds)
  ));
}
