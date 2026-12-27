import assert from "node:assert/strict";
import test from "node:test";

import { compareInTable, ordinal } from "../../../shared/leagueTable.ts";
import { standingsHref, standingsFromSearch } from "../../lib/standingsCompare.ts";

const row = (position: number, team: string, points: number) => ({
  position, team, points, played: 18, won: 0, drawn: 0, lost: 0,
  goals_for: 0, goals_against: 0, goal_difference: 0, form: [] as ("W" | "D" | "L")[],
});
const TABLE = [row(1, "Arsenal", 42), row(2, "Chelsea", 41), row(3, "Leeds", 41), row(7, "Everton", 30)];

test("the sentence names the higher team first, whichever side is at home", () => {
  assert.equal(compareInTable(TABLE, "Everton", "Arsenal").summary,
    "Arsenal are 6 places and 12 points above Everton.");
  assert.equal(compareInTable(TABLE, "Arsenal", "Chelsea").summary,
    "Arsenal are 1 place and 1 point above Chelsea.");
});

test("teams level on points are not described as points apart", () => {
  assert.equal(compareInTable(TABLE, "Leeds", "Chelsea").summary,
    "Chelsea are 1 place above Leeds, level on points.");
});

test("a team missing from the table is named, not given an invented place", () => {
  const one = compareInTable(TABLE, "Arsenal", "Coventry");
  assert.equal(one.home?.position, 1);
  assert.equal(one.away, null);
  assert.equal(one.summary, "Coventry are not in this table.");
  assert.equal(compareInTable(TABLE, "Hull", "Coventry").summary, "Hull and Coventry are not in this table.");
});

test("ordinals", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map(ordinal),
    ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd"]);
});

test("the league tables link carries the match there and back", () => {
  const href = standingsHref({ league: "E0", home: "Brighton & Hove", away: "Leeds" });
  assert.ok(href.startsWith("/standings?"));
  assert.deepEqual(standingsFromSearch(new URLSearchParams(href.split("?")[1])),
    { league: "E0", home: "Brighton & Hove", away: "Leeds" });
  assert.deepEqual(standingsFromSearch(new URLSearchParams("league=e1")), { league: "E1" });
  assert.equal(standingsFromSearch(new URLSearchParams("")), null);
  assert.equal(standingsFromSearch(new URLSearchParams("league=../x")), null);
});
