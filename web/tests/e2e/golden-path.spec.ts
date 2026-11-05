import { test, expect } from "playwright/test";

/**
 * Golden-path smoke tests. Ships covers landing → picks → predict →
 * accumulator → track-record → settings → signup flow. Any regression here
 * would materially degrade the demo experience, so this is our safety net.
 */

test.describe("Landing page", () => {
  test("predictor-led hero + accountable picks preview render", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Got a match in mind.*Let's check the numbers/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Choose the match you want to check/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Check a match free/i }).first()).toHaveAttribute("href", "#match-predictor-tool");
    await expect(page.getByRole("region", { name: /One of today's published picks/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /See our results/i })).toBeVisible();

    const hero = page.getByRole("region", { name: "BankerAI introduction" });
    const predictor = page.getByRole("region", { name: "Match Predictor" });
    const heroPicture = hero.locator(".landing-hero-picture");
    const heroImage = heroPicture.locator(".landing-hero-image");
    const [heroBox, predictorBox, heroImageState] = await Promise.all([
      hero.boundingBox(),
      predictor.boundingBox(),
      heroImage.evaluate((node) => ({
        animationName: getComputedStyle(node).animationName,
        currentSrc: (node as HTMLImageElement).currentSrc,
        fetchPriority: (node as HTMLImageElement).fetchPriority,
      })),
    ]);
    expect(heroBox).not.toBeNull();
    expect(predictorBox).not.toBeNull();
    expect(predictorBox!.y).toBeGreaterThanOrEqual(heroBox!.y + heroBox!.height);
    expect(heroImageState.currentSrc).toContain(
      page.viewportSize()!.width >= 768
        ? "bankerai-football-hero.webp"
        : "bankerai-football-hero-mobile.webp",
    );
    expect(heroImageState.fetchPriority).toBe("high");
    expect(heroImageState.animationName).toContain("landing-hero-camera");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => heroImage.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  });

  test("start-free CTA opens login", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Start free", exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: /Log in or sign up/i })).toBeVisible();
  });

  test("supporting scenes are lazy, animated and respect reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");

    const predictorScene = page.getByRole("region", { name: "Match Predictor" });
    const recordScene = page.getByRole("region", { name: "Recent track record" });
    const predictorImage = predictorScene.locator(".home-feature-image");
    const recordImage = recordScene.locator(".home-feature-image");

    await expect(predictorImage).toHaveAttribute("src", "/bankerai-home-predictor.webp");
    await expect(recordImage).toHaveAttribute("src", "/bankerai-home-record.webp");
    await expect(predictorImage).toHaveAttribute("loading", "lazy");
    await expect(recordImage).toHaveAttribute("loading", "lazy");
    await expect.poll(() => predictorImage.evaluate((node) => getComputedStyle(node).animationName)).toBe("home-feature-camera");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => predictorImage.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
    await expect.poll(() => recordImage.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  });
});

test.describe("Predict", () => {
  test("uses an animated stadium backdrop without moving the predictor", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/predict");

    const picture = page.locator(".predict-page-picture");
    const panel = page.locator(".predict-page-panel");
    const fixtureCard = page.locator(".predict-glass-card").first();
    const heading = page.getByRole("heading", { name: "Match predictor" });
    await expect(fixtureCard).toBeVisible();
    const [style, pictureBox, panelStyle, fixtureCardStyle, headingBefore] = await Promise.all([
      picture.evaluate((node) => ({
        animationName: getComputedStyle(node).animationName,
        backgroundImage: getComputedStyle(node).backgroundImage,
        position: getComputedStyle(node).position,
      })),
      picture.boundingBox(),
      panel.evaluate((node) => ({
        backdropFilter: getComputedStyle(node).backdropFilter,
        backgroundImage: getComputedStyle(node).backgroundImage,
        glowAnimation: getComputedStyle(node, "::before").animationName,
      })),
      fixtureCard.evaluate((node) => ({
        backdropFilter: getComputedStyle(node).backdropFilter,
        backgroundImage: getComputedStyle(node).backgroundImage,
      })),
      heading.boundingBox(),
    ]);
    expect(style.backgroundImage).toContain("bankerai-predict-stadium.webp");
    expect(style.animationName).toBe("predict-page-camera");
    expect(style.position).toBe("fixed");
    expect(pictureBox).not.toBeNull();
    expect(pictureBox!.height).toBeGreaterThanOrEqual(await page.evaluate(() => innerHeight));
    expect(panelStyle.backgroundImage).toContain("linear-gradient");
    expect(panelStyle.backdropFilter).not.toBe("none");
    expect(panelStyle.glowAnimation).toBe("predict-panel-glow");
    expect(fixtureCardStyle.backgroundImage).toContain("linear-gradient");
    expect(fixtureCardStyle.backdropFilter).not.toBe("none");

    const transforms = await picture.evaluate((node) => {
      const animation = node.getAnimations()[0];
      if (!animation) return null;
      animation.pause();
      animation.currentTime = 0;
      const start = getComputedStyle(node).transform;
      animation.currentTime = 10000;
      return { start, middle: getComputedStyle(node).transform };
    });
    expect(transforms).not.toBeNull();
    expect(transforms!.start).not.toBe(transforms!.middle);
    expect(await heading.boundingBox()).toEqual(headingBefore);

    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => picture.evaluate((node) => getComputedStyle(node).position)).toBe("fixed");
    expect((await picture.boundingBox())!.height).toBeGreaterThanOrEqual(await page.evaluate(() => innerHeight));
    await expect(page.locator("footer")).toBeVisible();
    expect(await page.locator("footer").evaluate((node) => getComputedStyle(node).backdropFilter)).not.toBe("none");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => picture.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
    await expect.poll(() => panel.evaluate((node) => getComputedStyle(node, "::before").animationName)).toBe("none");
  });

  test("AI Picks handoff opens only the selected fixture", async ({ page }) => {
    await page.route("**/leagues", async (route) => {
      // Reproduce the production race: fixtures can arrive before league
      // metadata. A late metadata response must not clear the chosen match.
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.fulfill({ json: [
        { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: true, elo_only: false },
      ] });
    });
    await page.route("**/teams?**", (route) => route.fulfill({ json: ["Arsenal", "Leeds"] }));
    await page.route("**/fixtures?**", (route) => route.fulfill({ json: {
      league: "E0",
      league_name: "Premier League",
      updated: "2026-10-10T08:00:00Z",
      count: 2,
      fixtures: [
        {
          date: "2026-10-10T12:30:00Z",
          home: "Arsenal",
          away: "Leeds",
          predictable: true,
        },
        {
          date: "2026-10-11T15:00:00Z",
          home: "Chelsea",
          away: "Liverpool",
          predictable: true,
        },
      ],
    } }));
    await page.route("**/team/form?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/h2h?**", (route) => route.fulfill({ status: 404, json: {} }));

    await page.goto(
      "/predict?ctx=1&league=E0&leagueName=Premier+League&date=2026-10-10T00%3A00%3A00&home=Arsenal&away=Leeds&source=picks",
    );

    // A match that arrives by link is selected, not run: one button, no spent allowance.
    await expect(page.getByRole("button", { name: "Show the prediction" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole("button", { name: "Show the prediction" })).toBeVisible();
    await expect(page.getByText("Arsenal v Leeds").first()).toBeVisible();
    await expect(page.getByRole("list", { name: /Upcoming fixtures/i })).toHaveCount(0);
    await expect(page.getByRole("combobox", { name: "Competition" })).toHaveCount(0);
  });

  test("league picker distinguishes unavailable schedules", async ({ page }) => {
    await page.goto("/predict");
    await expect(page.getByRole("radiogroup", { name: /Choose a league/i })).toBeVisible();
    // The rail holds leagues with a schedule; the rest are in the dropdown, marked.
    await expect(page.getByRole("radio", { name: /no fixtures/i })).toHaveCount(0);
    const competition = page.getByRole("combobox", { name: "Competition" });
    await expect(competition).toBeVisible();
    await competition.click();
    await expect(page.getByRole("option", { name: /no schedule/i }).first()).toBeVisible();
  });

  test("selecting a live league loads teams", async ({ page }) => {
    await page.goto("/predict");
    await page.getByRole("radio", { name: "La Liga" }).click();
    await expect(page.getByRole("radio", { name: "La Liga" })).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Team (optional)" })).toBeVisible();
  });

  test("international close calls keep their precision and national-team explanation", async ({ page }) => {
    await page.route("**/leagues", (route) => route.fulfill({ json: [
      { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: false, elo_only: false },
      { code: "NATIONS", name: "UEFA Nations League", country: "International", flag: "🇪🇺", has_fixtures: true, elo_only: true },
    ] }));
    await page.route("**/teams?**", (route) => {
      const league = new URL(route.request().url()).searchParams.get("league");
      return route.fulfill({ json: league === "NATIONS" ? ["Croatia", "Spain"] : ["Arsenal", "Chelsea"] });
    });
    await page.route("**/fixtures?**", (route) => {
      const league = new URL(route.request().url()).searchParams.get("league");
      return route.fulfill({ json: league === "NATIONS" ? {
        league: "NATIONS",
        league_name: "UEFA Nations League",
        updated: "2026-10-06T10:00:00Z",
        count: 1,
        fixtures: [{
          date: "2026-10-10T19:45:00Z",
          home: "Croatia",
          away: "Spain",
          book_home: null,
          book_draw: null,
          book_away: null,
          predictable: true,
        }],
      } : { league: "E0", updated: null, count: 0, fixtures: [] } });
    });
    await page.route("**/team/form?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/h2h?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/predict", (route) => route.request().method() === "POST" ? route.fulfill({ json: {
      home: "Croatia",
      away: "Spain",
      league: "NATIONS",
      model_kind: "international_elo",
      model_status: "under_validation",
      model_warning: "International estimates are under validation. They are excluded from AI Picks and accumulators until the replacement passes its launch checks.",
      model_fresh: true,
      elo_only: true,
      p_home: 0.3571816934,
      p_draw: 0.28,
      p_away: 0.3628183066,
      odds_home: 2.80,
      odds_draw: 3.57,
      odds_away: 2.76,
      lambda_home: null,
      lambda_away: null,
      most_likely_score: null,
      top_scores: [],
      markets_locked: false,
      used_today: 1,
      daily_limit: 2,
      anonymous: true,
      already_counted: false,
      allowance_scope: "daily",
      allowance_league: null,
    } }) : route.continue());

    await page.goto("/predict");
    const competition = page.getByRole("combobox", { name: "Competition", exact: true });
    await expect(competition).toContainText("Premier League");
    await competition.press("Enter");
    await competition.press("Home");
    await competition.press("Enter");
    await expect(competition).toContainText("UEFA Nations League");
    // One tap on the match runs it.
    await page.getByRole("button", { name: /Croatia v Spain/ }).click();

    await expect(page.getByText("Too close to call")).toBeVisible();
    await expect(page.getByText("Slight lean: Spain to win")).toBeVisible();
    await expect(page.getByText("Croatia win").locator("..").getByText("35.7%")).toBeVisible();
    await expect(page.getByText("Spain win").locator("..").getByText("36.3%")).toBeVisible();
    await expect(page.getByText(/ahead by only 0.6 percentage points/i).first()).toBeVisible();
    await expect(page.getByText("International model under validation.")).toBeVisible();
    await expect(page.getByText(/excluded from AI Picks and accumulators/i)).toBeVisible();
    await expect(page.getByText(/separate national-team Elo model/i).first()).toBeVisible();
    await expect(page.getByText(/two clubs are compared/i)).toHaveCount(0);
  });

  test("all-market selections stay readable on phone widths", async ({ page }) => {
    await page.route("**/leagues", (route) => route.fulfill({ json: [
      { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: true, elo_only: false },
    ] }));
    await page.route("**/teams?**", (route) => route.fulfill({ json: ["Ipswich", "Nottingham Forest"] }));
    await page.route("**/fixtures?**", (route) => route.fulfill({ json: {
      league: "E0",
      league_name: "Premier League",
      updated: "2026-10-20T12:00:00Z",
      count: 1,
      fixtures: [{
        date: "2026-10-21T19:45:00Z",
        home: "Ipswich",
        away: "Nottingham Forest",
        predictable: true,
      }],
    } }));
    await page.route("**/team/form?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/h2h?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/predict", (route) => route.request().method() === "POST" ? route.fulfill({ json: {
      home: "Ipswich",
      away: "Nottingham Forest",
      league: "E0",
      model_kind: "domestic_model",
      calibrated: true,
      p_home: 0.13,
      p_draw: 0.20,
      p_away: 0.67,
      odds_home: 7.69,
      odds_draw: 5,
      odds_away: 1.49,
      lambda_home: 0.7,
      lambda_away: 1.8,
      most_likely_score: { home: 0, away: 1 },
      top_scores: [{ h: 0, a: 1, p: 0.15 }],
      markets_locked: false,
      markets: {
        btts_yes: 0.49,
        btts_no: 0.51,
        over_1_5: 0.71,
        under_1_5: 0.29,
        over_2_5: 0.46,
        under_2_5: 0.54,
        over_3_5: 0.24,
        under_3_5: 0.76,
        draw_at_90: 0.20,
        clean_sheet_home: 0.17,
        clean_sheet_away: 0.50,
        home_margin_1: 0.08,
        home_margin_2: 0.03,
        home_margin_3plus: 0.02,
        away_margin_1: 0.28,
        away_margin_2: 0.21,
        away_margin_3plus: 0.18,
        ht_home: 0.17,
        ht_draw: 0.36,
        ht_away: 0.47,
      },
      used_today: 1,
      daily_limit: 10,
      anonymous: false,
      already_counted: false,
      allowance_scope: "per_league",
      allowance_league: "E0",
    } }) : route.continue());

    await page.goto(
      "/predict?ctx=1&league=E0&leagueName=Premier+League&date=2026-10-21T19%3A45%3A00Z&home=Ipswich&away=Nottingham+Forest&source=picks",
    );
    await page.getByRole("button", { name: "Show the prediction" }).click();

    const market = page.getByRole("region", { name: "Full-time result (1X2)" });
    await expect(market).toBeVisible();
    const grid = market.locator('[data-market-options="3"]');
    const selections = grid.locator("[data-market-selection]");
    await expect(selections).toHaveCount(3);

    const layout = await selections.evaluateAll((nodes) => nodes.map((node) => {
      const box = node.getBoundingClientRect();
      return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width) };
    }));
    if ((page.viewportSize()?.width ?? 1280) < 640) {
      expect(new Set(layout.map((item) => item.y)).size).toBe(3);
      expect(new Set(layout.map((item) => item.x)).size).toBe(1);
    } else {
      expect(new Set(layout.map((item) => item.y)).size).toBe(1);
      expect(new Set(layout.map((item) => item.x)).size).toBe(3);
    }
    await expect(market.getByText("Nottingham Forest (2)", { exact: true })).toBeVisible();
    expect(await market.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  });

  test("result & goals combos and team goals add to the slip as one leg", async ({ page }) => {
    // The slip drops a leg once its match has kicked off, so the fixture
    // must be in the future whenever this runs.
    const kickoff = new Date(Date.now() + 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    await page.route("**/leagues", (route) => route.fulfill({ json: [
      { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: true, elo_only: false },
    ] }));
    await page.route("**/teams?**", (route) => route.fulfill({ json: ["Ipswich", "Nottingham Forest"] }));
    await page.route("**/fixtures?**", (route) => route.fulfill({ json: {
      league: "E0", league_name: "Premier League", updated: "2026-10-20T12:00:00Z", count: 1,
      fixtures: [{ date: kickoff, home: "Ipswich", away: "Nottingham Forest", predictable: true }],
    } }));
    await page.route("**/team/form?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/h2h?**", (route) => route.fulfill({ status: 404, json: {} }));
    const combos: Record<string, number> = {};
    for (const [r, p] of [["home", 0.13], ["draw", 0.20], ["away", 0.67]] as const) {
      for (const c of ["gg", "ng", "over_1_5", "over_2_5", "under_2_5", "under_3_5"]) combos[`${r}_and_${c}`] = p / 2;
    }
    for (const d of ["1x", "x2", "12"]) for (const c of ["over_1_5", "over_2_5", "gg"]) combos[`dc_${d}_and_${c}`] = 0.4;
    await page.route("**/predict", (route) => route.request().method() === "POST" ? route.fulfill({ json: {
      home: "Ipswich", away: "Nottingham Forest", league: "E0", model_kind: "domestic_model", calibrated: true,
      p_home: 0.13, p_draw: 0.20, p_away: 0.67, odds_home: 7.69, odds_draw: 5, odds_away: 1.49,
      lambda_home: 0.7, lambda_away: 1.8, most_likely_score: { home: 0, away: 1 },
      top_scores: [{ h: 0, a: 1, p: 0.15 }], markets_locked: false,
      markets: {
        btts_yes: 0.49, btts_no: 0.51, over_1_5: 0.71, under_1_5: 0.29, over_2_5: 0.46, under_2_5: 0.54,
        over_3_5: 0.24, under_3_5: 0.76, draw_at_90: 0.20, clean_sheet_home: 0.17, clean_sheet_away: 0.50,
        home_margin_1: 0.08, home_margin_2: 0.03, home_margin_3plus: 0.02,
        away_margin_1: 0.28, away_margin_2: 0.21, away_margin_3plus: 0.18,
        ht_home: 0.17, ht_draw: 0.36, ht_away: 0.47,
        ...combos, gg_and_over_2_5: 0.36, gg_and_under_2_5: 0.13,
        home_over_0_5: 0.50, home_under_0_5: 0.50, home_over_1_5: 0.16, home_under_1_5: 0.84,
        home_over_2_5: 0.03, home_under_2_5: 0.97, away_over_0_5: 0.83, away_under_0_5: 0.17,
        away_over_1_5: 0.54, away_under_1_5: 0.46, away_over_2_5: 0.27, away_under_2_5: 0.73,
      },
      used_today: 1, daily_limit: 10, anonymous: false, already_counted: false,
      allowance_scope: "per_league", allowance_league: "E0",
    } }) : route.continue());

    await page.goto(
      `/predict?ctx=1&league=E0&leagueName=Premier+League&date=${encodeURIComponent(kickoff)}&home=Ipswich&away=Nottingham+Forest&source=picks`,
    );
    await page.getByRole("button", { name: "Show the prediction" }).click();

    // 6 result rows + 3 double-chance rows + GG & Over/Under 2.5.
    await page.locator("summary", { hasText: "Result & goals combos" }).click();
    await expect(page.getByText("· 10 markets")).toBeVisible();
    const gg = page.getByRole("region", { name: "Result & GG" });
    const pick = gg.getByRole("button", { name: /Nottingham Forest & GG \(2 & GG\)/ });
    await pick.click();
    await expect(pick).toHaveAttribute("aria-pressed", "true");
    expect(await gg.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

    await page.locator("summary", { hasText: "Team goals" }).click();
    const away = page.getByRole("region", { name: "Nottingham Forest goals — Over/Under" });
    await expect(away.getByText("1.5", { exact: true })).toBeVisible();
    expect(await away.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  });
});

test.describe("Picks", () => {
  test("uses the full-page AI Picks stadium with reduced-motion support", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/picks");

    const picture = page.locator(".cinematic-page-picture--picks");
    const panel = page.locator(".cinematic-page-panel");
    const [pictureStyle, panelStyle] = await Promise.all([
      picture.evaluate((node) => ({
        animationName: getComputedStyle(node).animationName,
        backgroundImage: getComputedStyle(node).backgroundImage,
        position: getComputedStyle(node).position,
      })),
      panel.evaluate((node) => ({
        backdropFilter: getComputedStyle(node).backdropFilter,
        backgroundImage: getComputedStyle(node).backgroundImage,
      })),
    ]);

    expect(pictureStyle.backgroundImage).toContain("bankerai-picks-stadium.webp");
    expect(pictureStyle.animationName).toBe("cinematic-page-camera");
    expect(pictureStyle.position).toBe("fixed");
    expect(panelStyle.backgroundImage).toContain("linear-gradient");
    expect(panelStyle.backdropFilter).not.toBe("none");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => picture.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  });

  test("groups allowed markets into one accessible card per fixture", async ({ page }) => {
    const common = {
      league: "E0",
      league_name: "Premier League",
      flag: "🏴",
      home: "Arsenal",
      away: "Chelsea",
      pick_prob: 0.72,
      fair_odds: 1.39,
      book_odds: null,
      edge: 0,
      confidence: 0.8,
      expected_score: { home: 2, away: 1 },
      actual_score: null,
      correct: null,
      status: "pending",
      reasons: ["Published before kickoff."],
      kickoff_precision: "date",
    };
    await page.route("**/picks?**", (route) => route.fulfill({ json: {
      tier: "waitlist",
      tier_label: "Free",
      tier_limit: 3,
      asked: 20,
      returned: 3,
      picks: [
        {
          ...common,
          fixture_id: "fx_arsenal_chelsea",
          date: "2027-02-11",
          pick_team: "Arsenal",
          pick_label: "H",
          market: "1X2",
          selection: "Arsenal to win",
        },
        {
          ...common,
          fixture_id: "fx_arsenal_chelsea",
          date: "2027-02-11",
          pick_team: "Both teams",
          pick_label: "BTTS_Y",
          market: "BTTS",
          selection: "Both teams to score",
        },
        {
          ...common,
          fixture_id: "fx_rematch",
          date: "2027-05-19",
          pick_team: "Chelsea",
          pick_label: "A",
          market: "1X2",
          selection: "Chelsea to win",
        },
      ],
    } }));

    await page.goto("/picks");

    await expect(page.getByRole("heading", { name: "Arsenal v Chelsea" })).toHaveCount(2);
    await expect(page.getByText("2 predictions", { exact: true })).toBeVisible();
    // A single prediction is not counted: "1 prediction" only took a line.
    await expect(page.getByText("1 prediction", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Match ID fx_arsenal_chelsea", { exact: true })).toBeVisible();
    await expect(page.getByText(/time TBC/i).first()).toBeVisible();
    await expect(page.getByText("Pending", { exact: true })).toHaveCount(3);
    await expect(page.getByRole("heading", { name: "Don't miss the next relevant match" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Sign in and choose/i })).toHaveAttribute("href", "/login?next=/notifications");
    await expect(page.getByRole("button", { name: "Maybe later" })).toBeVisible();
    // Cards add to the slip in place; the per-card Accumulator link is gone.
    await expect(page.getByRole("button", { name: /^Add .* for Arsenal v Chelsea to your slip$/ }).first()).toBeVisible();

    const details = page.locator("summary").filter({ hasText: "Show prediction details" }).first();
    await details.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("AI Insight", { exact: true }).first()).toBeVisible();

    await page.getByRole("button", { name: "Maybe later" }).click();
    await expect(page.getByRole("heading", { name: "Don't miss the next relevant match" })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Don't miss the next relevant match" })).toHaveCount(0);
  });

  test("shows current filters and honest load state", async ({ page }) => {
    await page.goto("/picks");
    await expect(page.getByRole("heading", { name: /Today's AI Picks/i })).toBeVisible();
    const mobileFilters = page.getByRole("button", { name: /Search and filters|Adjust active filters/i });
    if (await mobileFilters.isVisible()) await mobileFilters.click();
    await expect(page.getByRole("group", { name: "Minimum estimated chance" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Full-time (1X2)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "BTTS / GG–NG" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Total goals O/U" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Upcoming picks/i })).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Search picks" })).toBeVisible();
    const analyseLink = page.getByRole("link", { name: /Analyse .* yourself/ }).first();
    await expect(analyseLink).toBeVisible();
    await expect(analyseLink).toHaveAttribute("href", /\/predict\?.*home=.*&away=.*/);
  });

  test("estimated-chance and market filters are keyboard-operable", async ({ page }) => {
    await page.goto("/picks");
    const mobileFilters = page.getByRole("button", { name: /Search and filters|Adjust active filters/i });
    if (await mobileFilters.isVisible()) await mobileFilters.click();
    const confidence = page.getByRole("button", { name: "65%+" });
    await confidence.focus();
    await page.keyboard.press("Enter");
    await expect(confidence).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("group", { name: "Market" })).toBeVisible();
  });
});

test.describe("Accumulator", () => {
  test("rejects a malformed Diamond Lab request before entitlement checks", async ({ request }) => {
    const response = await request.post("/api/accumulator/diamond", {
      data: null,
    });
    expect(response.status()).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_json" });
  });

  test("denies Diamond Lab generation without a verified session", async ({ request }) => {
    const response = await request.post("/api/accumulator/diamond", {
      data: {
        email: "reader@example.com",
        approach: "balanced",
        legs: 8,
        allowedPickKeys: [],
      },
    });
    expect(response.status()).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ error: "login_required" });
  });

  test("uses the full-page accumulator stadium with reduced-motion support", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/accumulator");

    const picture = page.locator(".cinematic-page-picture--accumulator");
    const panel = page.locator(".cinematic-page-panel");
    const [pictureStyle, panelStyle] = await Promise.all([
      picture.evaluate((node) => ({
        animationName: getComputedStyle(node).animationName,
        backgroundImage: getComputedStyle(node).backgroundImage,
        position: getComputedStyle(node).position,
      })),
      panel.evaluate((node) => ({
        backdropFilter: getComputedStyle(node).backdropFilter,
        backgroundImage: getComputedStyle(node).backgroundImage,
      })),
    ]);

    expect(pictureStyle.backgroundImage).toContain("bankerai-accumulator-stadium.webp");
    expect(pictureStyle.animationName).toBe("cinematic-page-camera");
    expect(pictureStyle.position).toBe("fixed");
    expect(panelStyle.backgroundImage).toContain("linear-gradient");
    expect(panelStyle.backdropFilter).not.toBe("none");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => picture.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  });

  test("signed-out users see the paid-feature gate and risk explanation", async ({ page }) => {
    await page.goto("/accumulator");
    await expect(page.getByRole("heading", { name: /Accumulator builder/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Before you build one/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Sign in to build accumulators/i })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });
});

test.describe("Extended cinematic page themes", () => {
  const routes = [
    { path: "/coach", variant: "coach", asset: "bankerai-coach-stadium.webp" },
    { path: "/tracker", variant: "tracker", asset: "bankerai-tracker-stadium.webp" },
    { path: "/track-record", variant: "performance", asset: "bankerai-performance-stadium.webp" },
    { path: "/pricing", variant: "conversion", asset: "bankerai-conversion-stadium.webp" },
  ] as const;

  for (const route of routes) {
    test(`${route.path} uses its animated, accessible background`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(route.path);

      const scene = page.locator(`[data-cinematic-page="${route.variant}"]`);
      const picture = scene.locator(`.cinematic-page-picture--${route.variant}`);
      const panel = scene.locator(".cinematic-page-panel");
      await expect(scene).toBeVisible();

      const [pictureStyle, panelStyle] = await Promise.all([
        picture.evaluate((node) => ({
          animationName: getComputedStyle(node).animationName,
          backgroundImage: getComputedStyle(node).backgroundImage,
          position: getComputedStyle(node).position,
        })),
        panel.evaluate((node) => ({
          backdropFilter: getComputedStyle(node).backdropFilter,
          backgroundImage: getComputedStyle(node).backgroundImage,
        })),
      ]);

      expect(pictureStyle.backgroundImage).toContain(route.asset);
      expect(pictureStyle.animationName).toBe("cinematic-page-camera");
      expect(pictureStyle.position).toBe("fixed");
      expect(panelStyle.backgroundImage).toContain("linear-gradient");
      expect(panelStyle.backdropFilter).not.toBe("none");

      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect.poll(() => picture.evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
    });
  }

  test("shared routes reuse the intended performance and conversion themes", async ({ page }) => {
    await page.goto("/leaderboard");
    await expect(page.locator('[data-cinematic-page="performance"]')).toBeVisible();

    await page.goto("/login");
    await expect(page.locator('[data-cinematic-page="conversion"]')).toBeVisible();
  });
});

test.describe("More navigation", () => {
  test("uses the animated More stadium in both navigation layouts", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");

    const isMobile = (page.viewportSize()?.width ?? 1280) < 768;
    if (isMobile) {
      await page.getByRole("button", { name: "More options" }).click();
    } else {
      await page.getByRole("button", { name: "More", exact: true }).click();
    }

    const surface = page.locator(".more-menu-surface").filter({ visible: true });
    await expect(surface).toBeVisible();
    const style = await surface.evaluate((node) => ({
      backdropFilter: getComputedStyle(node).backdropFilter,
      backgroundImage: getComputedStyle(node, "::before").backgroundImage,
      animationName: getComputedStyle(node, "::before").animationName,
    }));
    expect(style.backgroundImage).toContain("bankerai-more-stadium.webp");
    expect(style.animationName).toBe("more-menu-camera");
    expect(style.backdropFilter).not.toBe("none");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => surface.evaluate((node) => getComputedStyle(node, "::before").animationName)).toBe("none");
  });
});

test.describe("Track Record", () => {
  test("settled-only metrics + commitment proof render", async ({ page }) => {
    await page.goto("/track-record");
    await expect(page.getByRole("heading", { name: /Track record/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Historical performance/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Rolling hit rate/i })).toBeVisible();
    await expect(page.getByText(/ROI and profit are therefore not published here/i)).toBeVisible();
    await expect(page.getByText(/SHA-256/i)).toBeVisible();
  });
});

test.describe("Decision tools", () => {
  test("tracker explains signed-out storage and accepts keyboard entry", async ({ page }) => {
    await page.goto("/tracker");
    await expect(page.getByRole("heading", { name: /Personal bet tracker/i })).toBeVisible();
    await expect(page.getByText(/stored in this browser only/i)).toBeVisible();
    const add = page.getByRole("button", { name: /Log a bet/i });
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel(/Selection/i)).toBeVisible();
    await expect(page.getByLabel(/Bookmaker odds/i)).toBeVisible();
  });

  test("coach and privacy disclose saved account data", async ({ page }) => {
    await page.goto("/coach");
    await expect(page.getByRole("heading", { name: "Ask the Coach", exact: true })).toBeVisible();
    await expect(page.getByText(/Chat with a football pundit that can read available form/i)).toBeVisible();
    await page.goto("/privacy");
    await expect(page.getByText(/If you save Coach conversations/i)).toBeVisible();
    await expect(page.getByText(/If you use the signed-in Bet Tracker/i)).toBeVisible();
  });
});

test.describe("Theme toggle", () => {
  test("switching theme swaps the transparent token-coloured logo", async ({ page }) => {
    await page.goto("/");
    const lightLogo = page.locator(".brand-logo-light").first();
    const darkLogo = page.locator(".brand-logo-dark").first();
    const before = await page.evaluate(() => document.documentElement.classList.contains("light"));
    await expect(before ? lightLogo : darkLogo).toBeVisible();
    await expect(before ? darkLogo : lightLogo).toBeHidden();
    await expect(page.locator(".brand-logo").first()).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.getByRole("button", { name: /Switch to (light|dark) mode/i }).click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(!before);
    await expect(before ? darkLogo : lightLogo).toBeVisible();
    await expect(before ? lightLogo : darkLogo).toBeHidden();
    await page.getByRole("button", { name: /Switch to (light|dark) mode/i }).click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(before);
  });
});

test.describe("Referral tracking", () => {
  test("ref query param persists to localStorage", async ({ page }) => {
    await page.goto("/?ref=TESTCODE123");
    await expect.poll(async () => page.evaluate(() => localStorage.getItem("bankerai_referred_by")))
      .toBe("TESTCODE123");
  });
});

test.describe("PWA metadata", () => {
  test("manifest.json is served and well-formed", async ({ request, baseURL }) => {
    const r = await request.get(`${baseURL}/manifest.json`);
    expect(r.ok()).toBeTruthy();
    const json = await r.json();
    expect(json.name).toBe("BankerAI");
    expect(json.start_url).toBe("/");
  });
  test("sitemap + robots respond", async ({ request, baseURL }) => {
    const sitemap = await request.get(`${baseURL}/sitemap.xml`);
    expect(sitemap.ok()).toBeTruthy();
    const robots = await request.get(`${baseURL}/robots.txt`);
    expect(robots.ok()).toBeTruthy();
  });
});
