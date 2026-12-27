import assert from "node:assert/strict";
import test from "node:test";

import { EUROPEAN_COMPETITIONS, describeDomestic, type DomesticPosition } from "../../../shared/leagueTable.ts";

const side = (position: number, name: string, season = "2026-2027"): DomesticPosition => ({
  league: "X", name, season, updated: "2026-12-26", teams: 18,
  row: { position, team: "T", played: 1, won: 1, drawn: 0, lost: 0, goals_for: 1, goals_against: 0,
    goal_difference: 1, points: 3, form: ["W"] },
});

test("each club is placed in its own league, never above or below the other", () => {
  assert.equal(
    describeDomestic("Galatasaray", "Feyenoord", { home: side(1, "Turkish Süper Lig"), away: side(6, "Eredivisie") }),
    "Galatasaray are 1st of 18 in the Turkish Süper Lig. Feyenoord are 6th of 18 in the Eredivisie.",
  );
});

test("a club with no current table is said to have none", () => {
  assert.equal(describeDomestic("A", "B", { home: null, away: side(2, "La Liga") }),
    "We have no current league table for A. B are 2nd of 18 in La Liga.");
});

test("a league name already carrying an article is not given another", () => {
  assert.match(describeDomestic("A", "B", { home: side(2, "Ligue 1"), away: side(3, "Serie A") }),
    /in Ligue 1\. B are 3rd of 18 in Serie A\./);
});

test("only the three European club competitions compare across leagues", () => {
  assert.deepEqual(["UCL", "UEL", "UECL", "E0", "NATIONS"].filter((c) => EUROPEAN_COMPETITIONS.has(c)),
    ["UCL", "UEL", "UECL"]);
});
