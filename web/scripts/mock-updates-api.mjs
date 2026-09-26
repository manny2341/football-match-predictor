import http from "node:http";

const port = Number(process.env.PORT || 18080);
let mode = "loaded";
let predictionsMode = "loaded";
let opsMode = "loaded";
let opsTokens = [];

const leagues = [
  { code: "E0", name: "Premier League", flag: "🇬🇧", has_fixtures: true },
  { code: "SP1", name: "La Liga", flag: "🇪🇸", has_fixtures: true },
  { code: "I1", name: "Serie A", flag: "🇮🇹", has_fixtures: true },
];

function futureDate(offset) {
  return new Date(Date.UTC(2026, 8, 27 + offset, 14 + (offset % 5), 0)).toISOString();
}

const fixtureRows = {
  E0: [
    { date: futureDate(0), home: "Arsenal", away: "Chelsea", predictable: true },
    { date: futureDate(1), home: "Preview Town", away: "Sparse United", predictable: false },
    { date: futureDate(2), home: "AC </script><script>window.__pwned=1</script>", away: "Safe FC", predictable: true },
    ...Array.from({ length: 49 }, (_, index) => ({
      date: futureDate(index + 3),
      home: `Premier Home ${index + 1}`,
      away: `Premier Away ${index + 1}`,
      predictable: true,
    })),
  ],
  SP1: Array.from({ length: 40 }, (_, index) => ({
    date: futureDate(index + 60),
    home: `La Liga Home ${index + 1}`,
    away: `La Liga Away ${index + 1}`,
    predictable: index !== 7,
  })),
  I1: Array.from({ length: 24 }, (_, index) => ({
    date: futureDate(index + 110),
    home: `Serie A Home ${index + 1}`,
    away: `Serie A Away ${index + 1}`,
    predictable: true,
  })),
};

const shareablePick = {
  league: "E0",
  league_name: "Premier League",
  flag: "🇬🇧",
  date: futureDate(0),
  home: "Arsenal",
  away: "Chelsea",
  pick_team: "Arsenal",
  pick_label: "H",
  market: "1X2",
  selection: "Arsenal to win",
  pick_prob: 0.6234,
  fair_odds: 1.6,
  book_odds: 1.72,
  edge: 0.074,
  confidence: 0.6234,
  expected_score: { home: 2, away: 1 },
  actual_score: null,
  correct: null,
  reasons: ["Test fixture"],
};

const updates = [
  {
    slug: "safer-release-notes",
    title: "Safer product updates",
    summary: "Release notes now keep a valid page outline and safe media policy.",
    category: "feature",
    published_at: "2026-09-26T10:00:00+00:00",
    body: "# Release details\n\n- One clear change\n- One verified fix\n\n[Read the picks](/picks)\n\n[External source](https://example.com/source)\n\n![tracking pixel](https://tracker.invalid/pixel.png)\n\n| Surface | Result |\n| --- | --- |\n| Web | Passed |",
  },
  {
    slug: "coverage-expanded",
    title: "Coverage expanded",
    summary: "A second valid update proves the feed is not limited to one row.",
    category: "coverage",
    published_at: "2026-09-25T09:00:00+00:00",
    body: "Coverage notes with a `code sample`.",
  },
  // The page should reject malformed and duplicate upstream rows defensively.
  { ...Object.create(null), slug: "BAD SLUG", title: "Must not render", summary: "x", category: "fix", published_at: "not-a-date", body: "bad" },
  {
    slug: "coverage-expanded",
    title: "Duplicate must not render",
    summary: "duplicate",
    category: "fix",
    published_at: "2026-09-24T09:00:00+00:00",
    body: "duplicate",
  },
];

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host}`);
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Cache-Control", "no-store");

  if (request.method === "OPTIONS") {
    response.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token");
    response.writeHead(204);
    response.end();
    return;
  }

  if (url.pathname === "/control") {
    mode = url.searchParams.get("mode") || "loaded";
    predictionsMode = url.searchParams.get("predictions") || predictionsMode;
    opsMode = url.searchParams.get("ops") || opsMode;
    if (url.searchParams.get("resetOps") === "1") opsTokens = [];
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ mode, predictionsMode, opsMode, opsTokens }));
    return;
  }

  if (url.pathname === "/admin/pick-health") {
    const token = request.headers["x-admin-token"] || "";
    opsTokens.push(String(token));
    if (token !== "correct-token") {
      response.writeHead(401, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ detail: "invalid admin token" }));
      return;
    }
    if (opsMode === "error") {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ detail: "temporary" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    if (opsMode === "malformed") {
      response.end(JSON.stringify({ generated_at: "not-a-date", picks: null }));
      return;
    }
    const leaguesHealth = Array.from({ length: 38 }, (_, index) => ({
      code: `L${index + 1}`,
      name: `Competition with a long name ${index + 1}`,
      source: index % 2 ? "football-data" : "fixtures.csv",
      latest_fixture: "2026-09-30",
      latest_result: "2026-09-25",
      days_behind: index % 7,
      picks_total: 100 + index,
      picks_graded: 90 + index,
      picks_pending: 10,
      latest_graded: "2026-09-25",
      stale: index === 0,
      dormant: index === 1,
    }));
    response.end(JSON.stringify({
      generated_at: "2026-09-26T12:00:00Z",
      picks: {
        total: 1200,
        graded: 1100,
        pending: 100,
        invalid_missing_date: 1,
        latest_graded: "2026-09-25",
        earliest_pending: "2026-09-27",
        last_write: "2026-09-26T11:00:00Z",
      },
      invalid_rows: [{
        id: 7,
        match_date: null,
        league: "E0",
        home: "Very Long Home Team Name For Overflow Testing",
        away: "Very Long Away Team Name For Overflow Testing",
        pick_label: "H",
        created_at: "2026-09-20T10:00:00Z",
      }],
      leagues: leaguesHealth,
      stale_leagues: ["L1"],
      dormant_leagues: ["L2"],
      payments: {
        mode: "test",
        email_configured: false,
        warnings: ["Test warning: transactional email is not configured."],
      },
      sync: {
        last_success: "2026-09-26T08:00:00Z",
        last_failure: null,
        grading_failures: 0,
      },
    }));
    return;
  }

  if (url.pathname === "/leagues") {
    if (predictionsMode === "error") {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ detail: "schedule service unavailable" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(leagues));
    return;
  }

  if (url.pathname === "/fixtures") {
    const league = url.searchParams.get("league") || "";
    if (predictionsMode === "partial" && league === "SP1") {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ detail: "league feed unavailable" }));
      return;
    }
    const fixtures = predictionsMode === "empty" ? [] : (fixtureRows[league] || []);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ fixtures }));
    return;
  }

  if (url.pathname === "/team/form") {
    const team = url.searchParams.get("team") || "Unknown team";
    const noRecord = team === "Sparse United";
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(noRecord ? { team } : {
      team,
      form_string: "WWDLW<script>",
      streak: "2 wins",
      record: { W: 3, D: 1, L: 1 },
      goals_for: 9,
      goals_against: 5,
      goal_diff: 4,
    }));
    return;
  }

  if (url.pathname === "/picks") {
    if (predictionsMode === "error") {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ detail: "pick verification unavailable" }));
      return;
    }
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      tier: "waitlist",
      tier_label: "Free",
      tier_limit: 3,
      asked: Number(url.searchParams.get("n") || 10),
      returned: 1,
      picks: [shareablePick],
    }));
    return;
  }

  if (url.pathname === "/h2h") {
    const home = url.searchParams.get("home") || "Home";
    const away = url.searchParams.get("away") || "Away";
    const meetings = Array.from({ length: 6 }, (_, index) => ({
      date: `202${5 - index}-05-0${index + 1}`,
      home: index % 2 ? away : `${home} with a deliberately long historic name`,
      away: index % 2 ? `${home} with a deliberately long historic name` : away,
      score: `${index % 4}-${(index + 1) % 3}`,
    }));
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      total: meetings.length,
      home_team_wins: 3,
      away_team_wins: 2,
      draws: 1,
      avg_goals: 2.833,
      btts_pct: 66.7,
      meetings,
    }));
    return;
  }

  if (url.pathname === "/announcements") {
    if (mode === "slow") await new Promise((resolve) => setTimeout(resolve, 1200));
    if (mode === "error") {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ detail: "temporary" }));
      return;
    }
    const rows = mode === "empty" ? [] : updates;
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ count: rows.length, updates: rows }));
    return;
  }

  response.writeHead(404, { "Content-Type": "application/json" });
  response.end(JSON.stringify({ detail: "not found" }));
});

server.listen(port, "127.0.0.1", () => {
  console.log(`mock updates API listening on http://127.0.0.1:${port}`);
});
