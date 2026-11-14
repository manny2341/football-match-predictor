/** Shared public identity for fixtures and their market selections. */
export interface PickIdentityInput {
  fixture_id?: string;
  selection_id?: string;
  league: string;
  date?: string | null;
  home: string;
  away: string;
  market?: string;
  pick_label?: string;
  selection?: string;
}

function normalized(value: string | null | undefined): string {
  return (value || "").trim().toLocaleLowerCase("en").replace(/\s+/g, " ");
}

function derivedFixtureIdentity(value: PickIdentityInput): string {
  return JSON.stringify([
    normalized(value.league),
    normalized(value.date),
    normalized(value.home),
    normalized(value.away),
  ]);
}

/** Use server identity for accountable picks; derive one for manual predictor contexts. */
export function fixtureIdentity(value: PickIdentityInput): string {
  return value.fixture_id?.trim() || derivedFixtureIdentity(value);
}

/** One selection inside a fixture. Never merge distinct market questions. */
export function selectionIdentity(value: PickIdentityInput): string {
  return value.selection_id?.trim() || JSON.stringify([
    fixtureIdentity(value),
    normalized(value.market),
    normalized(value.pick_label) || normalized(value.selection),
  ]);
}
