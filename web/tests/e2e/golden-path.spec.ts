import { test, expect } from "playwright/test";

/**
 * Golden-path smoke tests. Ships covers landing → picks → predict →
 * accumulator → track-record → settings → signup flow. Any regression here
 * would materially degrade the demo experience, so this is our safety net.
 */

test.describe("Landing page", () => {
  test("hero carries a real published pick, the live record and the predictor", async ({ page }) => {
    await page.goto("/");
    const hero = page.getByRole("region", { name: "BankerAI introduction" });
    await expect(page.getByRole("heading", { name: /Got a match in mind.*Let's check the numbers/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Check a match free/i }).first()).toHaveAttribute("href", "#match-predictor-tool");
    await expect(page.getByRole("link", { name: /See our results/i })).toBeVisible();
    // A published pick sits in the hero, and is called today's only when it is.
    await expect(hero.getByRole("region", { name: /One of (today's|our next) published picks/i })).toBeVisible();
    // The button is on the first screen at every width.
    await expect(page.locator("#home-hero-cta")).toBeInViewport();

    // The live record strip adds up: graded = won + lost, and the percentage
    // is computed from those two numbers, not typed in.
    const record = page.getByRole("region", { name: /Live record/i });
    await expect(record).toBeVisible();
    const figure = async (id: string) => (await record.locator(`[data-figure="${id}"]`).textContent()) ?? "";
    const num = (t: string) => Number(t.replace(/[^0-9]/g, ""));
    const [graded, won, lost] = [num(await figure("graded")), num(await figure("won")), num(await figure("lost"))];
    expect(graded).toBeGreaterThan(0);
    expect(won + lost).toBe(graded);
    expect(await figure("rate")).toBe(`${((won / graded) * 100).toFixed(1)}%`);
    await expect(record.getByRole("link", { name: /Explore all results/i })).toHaveAttribute("href", "/track-record");

    // Plans and questions have their own page; the homepage links them.
    await expect(page.getByRole("navigation", { name: "Plans and help" }).getByRole("link", { name: /Plans and prices/ })).toHaveAttribute("href", "/pricing");
    await expect(page.getByRole("heading", { name: /Choose the match you want to check/i })).toBeVisible();

    const [heroBox, predictorBox] = await Promise.all([
      hero.boundingBox(),
      page.getByRole("region", { name: "Match Predictor" }).boundingBox(),
    ]);
    expect(predictorBox!.y).toBeGreaterThanOrEqual(heroBox!.y + heroBox!.height);
  });

  test("header ships Start free in the first HTML, not a loading box", async ({ request }) => {
    // The account slot was an empty pulsing box until the session loaded, so
    // the button popped in after hydration on every first visit.
    const html = await (await request.get("/track-record")).text();
    expect(html).toContain(">Start free<");
    expect(html).not.toMatch(/w-11 h-11 rounded-lg bg-ds-raised animate-pulse/);
  });

  test("start-free CTA opens the create-account page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Start free", exact: true }).click();
    await expect(page).toHaveURL(/\/signup/);
    await expect(page.getByRole("heading", { name: "Create your free account" })).toBeVisible();
  });

  test("signup is one create-account form, with the code option and a way to log in", async ({ page }) => {
    // "Start free" opened /login's two sign-in tabs; a first-time visitor had
    // to work out that signing in also created the account (owner, 23 Nov).
    await page.goto("/signup?next=/predict");
    await expect(page.getByRole("heading", { name: "Create your free account" })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "How to sign in" })).toHaveCount(0);
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("autocomplete", "new-password");
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Log in" }).last()).toHaveAttribute("href", "/login?next=%2Fpredict");

    await page.getByRole("button", { name: "Email me a code instead" }).click();
    await expect(page.getByRole("heading", { name: "Create your free account" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Email me a 6-digit code" })).toBeVisible();
    await page.getByRole("button", { name: "Use a password instead" }).click();
    await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  });

  test("login separates the magic link from email and password", async ({ page }) => {
    await page.goto("/login");
    const tabs = page.getByRole("radiogroup", { name: "How to sign in" });
    await expect(tabs.getByRole("radio", { name: "Magic link" })).toBeChecked();
    await expect(page.getByRole("button", { name: "Email me a 6-digit code" })).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);

    await tabs.getByText("Email & password").click();
    await expect(page.getByRole("heading", { name: "Log in", exact: true })).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("autocomplete", "current-password");

    await page.getByRole("button", { name: "Create an account" }).click();
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("autocomplete", "new-password");

    await page.getByRole("button", { name: "Log in", exact: true }).click();
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(page.getByRole("button", { name: "Email me a reset code" })).toBeVisible();
  });

  test("phones get a pinned check-a-match bar only where no other one is in view", async ({ page }) => {
    // Checks the rule at every scroll position rather than one assumed
    // layout: how far the predictor sits below the hero depends on live data
    // (a short record strip puts it on screen right after the hero, and then
    // the bar correctly stays hidden).
    await page.goto("/");
    const bar = page.locator('body > div > a[href="#match-predictor-tool"]');
    if ((page.viewportSize()?.width ?? 1280) >= 768) {
      await expect(bar).toBeHidden();
      return;
    }
    // The bar is portalled to <body> only after hydration (StickyCheckBar
    // renders null until mounted). On the slower CI runner the first
    // decision() ran before that and threw on a null link, every retry, from
    // 19 Nov 2026; locally hydration had always won the race.
    await bar.waitFor({ state: "attached" });
    // State, not paint: the wrapper's aria-hidden is the component's
    // decision. Reading computed opacity after a fixed wait failed on the
    // slower CI runner, which was still mid-way through the 300ms fade.
    const decision = () => page.evaluate(() => {
      const onScreen = (el: Element | null) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight;
      };
      const hero = document.getElementById("home-hero-cta")!;
      const expected = hero.getBoundingClientRect().bottom < 0
        && !onScreen(document.querySelector('[aria-label="Match Predictor"]'));
      const link = document.querySelector('body > div > a[href="#match-predictor-tool"]')!;
      return { expected, actual: link.parentElement!.getAttribute("aria-hidden") === "false" };
    });
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    let shownSomewhere = false;
    for (let y = 0; y < height; y += 400) {
      await page.evaluate((top) => scrollTo(0, top), y);
      await expect.poll(async () => {
        const d = await decision();
        return d.actual === d.expected;
      }, { message: `scrollY ${y}`, timeout: 3000 }).toBe(true);
      if ((await decision()).actual) {
        shownSomewhere = true;
        // Let the 300ms fade and slide finish before measuring position.
        await expect(bar.locator("..")).toHaveCSS("opacity", "1");
        await expect(bar.locator("..")).toHaveCSS("transform", /matrix\(1, 0, 0, 1, 0, 0\)|none/);
        const box = (await bar.boundingBox())!;
        const tabs = (await page.locator('nav[aria-label="Primary"]').boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(tabs.y);   // above the tab bar
      }
    }
    expect(shownSomewhere).toBe(true);   // the matches and the record always give it room
  });

  test("the record shows the latest results, one per match", async ({ page }) => {
    await page.goto("/");
    const rows = page.getByRole("region", { name: /Live record/i }).locator("ul li");
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(4);
    const matches = await rows.locator("[data-match]").allTextContents();
    expect(new Set(matches.map((m) => m.replace(/\d+–\d+/, "v"))).size).toBe(matches.length);
  });

  test("FAQ answers open from the keyboard", async ({ page }) => {
    await page.goto("/pricing");
    const faq = page.getByRole("region", { name: "Before you start" });
    const question = faq.locator("summary", { hasText: "Is BankerAI a bookmaker?" });
    await question.focus();
    await page.keyboard.press("Enter");
    await expect(faq.getByText(/We don.t accept, hold or settle bets/)).toBeVisible();
  });
});

test.describe("Leaderboard", () => {
  test("title and totals fit their boxes on a small phone", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/leaderboard");
    await expect(page.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeVisible();
    const spill = await page.evaluate(() => [...document.querySelectorAll("h1, .font-display")]
      .filter((el) => {
        const box = el.closest("header, .rounded-2xl")?.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        return box && (text.right > box.right || text.left < box.left);
      }).map((el) => el.textContent));
    expect(spill).toEqual([]);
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
    // Phones hold the scene still (globals.css, 23 Nov 2026): the moving
    // scene under glass made pages paint, blank and repaint on load.
    const phone = (page.viewportSize()?.width ?? 1280) < 768;
    expect(style.backgroundImage).toContain("bankerai-predict-stadium.webp");
    expect(style.animationName).toBe(phone ? "none" : "predict-page-camera");
    expect(style.position).toBe("fixed");
    expect(pictureBox).not.toBeNull();
    expect(pictureBox!.height).toBeGreaterThanOrEqual(await page.evaluate(() => innerHeight));
    expect(panelStyle.backgroundImage).toContain("linear-gradient");
    expect(panelStyle.backdropFilter).not.toBe("none");
    expect(panelStyle.glowAnimation).toBe(phone ? "none" : "predict-panel-glow");
    expect(fixtureCardStyle.backgroundImage).toContain("linear-gradient");
    // One blur, on the panel. A second per card re-sampled the scene on
    // every frame.
    expect(fixtureCardStyle.backdropFilter).toBe("none");

    const transforms = phone ? { start: "a", middle: "b" } : await picture.evaluate((node) => {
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

  test("a failed competition list says so and can be retried", async ({ page }) => {
    // Both sources fail: the API and the bundled fallback list. The rail used
    // to sit on its loading skeleton forever with the error swallowed.
    let fail = true;
    await page.route("**/leagues", (route) => fail
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: [
          { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: true, elo_only: false },
          { code: "SP1", name: "La Liga", country: "Spain", flag: "🇪🇸", has_fixtures: true, elo_only: false },
        ] }));
    await page.route("**/data/leagues.json", (route) => fail
      ? route.fulfill({ status: 404, body: "" })
      : route.continue());
    await page.goto("/predict");
    const alert = page.getByRole("alert").filter({ hasText: /couldn.t load the competitions/i });
    await expect(alert).toBeVisible({ timeout: 15_000 });
    fail = false;
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("radiogroup", { name: /Choose a league/i })).toBeVisible();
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

  test("Diamond sees the correct-score breakdown; other plans see where it lives", async ({ page }) => {
    // A Poisson grid in the shape the API sends: grid[home][away] 0-5.
    const pois = (l: number, k: number) => Math.exp(-l) * l ** k / [1, 1, 2, 6, 24, 120][k];
    const grid = [0, 1, 2, 3, 4, 5].map((i) => [0, 1, 2, 3, 4, 5].map((j) => pois(1.4, i) * pois(1.1, j)));
    const flat = grid.flatMap((row, h) => row.map((p, a) => ({ h, a, p, fair_odds: 1 / p })))
      .sort((x, y) => y.p - x.p);
    const breakdown = {
      grid,
      other: 1 - grid.flat().reduce((a, b) => a + b, 0),
      top: flat.slice(0, 10),
      exact_goals: ["0", "1", "2", "3", "4", "5", "6+"].map((goals, k) => ({ goals, p: 0.1 + k / 100, fair_odds: 9 })),
    };
    let diamond = true;
    await page.route("**/leagues", (route) => route.fulfill({ json: [
      { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: true, elo_only: false },
    ] }));
    await page.route("**/teams?**", (route) => route.fulfill({ json: ["Arsenal", "Chelsea"] }));
    await page.route("**/fixtures?**", (route) => route.fulfill({ json: {
      league: "E0", league_name: "Premier League", updated: "2026-10-20T12:00:00Z", count: 1,
      fixtures: [{ date: "2026-10-21T19:45:00Z", home: "Arsenal", away: "Chelsea", predictable: true }],
    } }));
    await page.route("**/team/form?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/h2h?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/predict", (route) => route.request().method() === "POST" ? route.fulfill({ json: {
      home: "Arsenal", away: "Chelsea", league: "E0", model_kind: "domestic_model", calibrated: true,
      p_home: 0.48, p_draw: 0.27, p_away: 0.25, odds_home: 2.08, odds_draw: 3.7, odds_away: 4,
      lambda_home: 1.4, lambda_away: 1.1, most_likely_score: { home: 1, away: 1 },
      top_scores: flat.slice(0, 5).map(({ h, a, p }) => ({ h, a, p })),
      markets_locked: false, markets: { btts_yes: 0.5, btts_no: 0.5 },
      ...(diamond ? { score_breakdown: breakdown } : { score_breakdown_locked: true }),
      used_today: 1, daily_limit: null, anonymous: false, already_counted: false, allowance_scope: "unlimited",
    } }) : route.continue());
    const url = "/predict?ctx=1&league=E0&leagueName=Premier+League&date=2026-10-21T19%3A45%3A00Z&home=Arsenal&away=Chelsea&source=picks";

    await page.goto(url);
    await page.getByRole("button", { name: "Show the prediction" }).click();
    const section = page.getByRole("region", { name: "Correct-score breakdown" });
    await expect(section).toBeVisible();
    await expect(section.locator("ol > li")).toHaveCount(10);
    await expect(section.getByRole("table")).toBeVisible();
    await expect(section.locator("tbody tr")).toHaveCount(6);
    await expect(section.getByText("6+", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    diamond = false;
    await page.goto(url);
    await page.getByRole("button", { name: "Show the prediction" }).click();
    await expect(page.getByText("Comes with Diamond.", { exact: false })).toBeVisible();
    await expect(page.getByRole("link", { name: "See Diamond →" })).toHaveAttribute("href", "/pricing");
    await expect(page.getByRole("region", { name: "Correct-score breakdown" })).toHaveCount(0);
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

    const phone = (page.viewportSize()?.width ?? 1280) < 768;
    expect(pictureStyle.backgroundImage).toContain("bankerai-picks-stadium.webp");
    expect(pictureStyle.animationName).toBe(phone ? "none" : "cinematic-page-camera");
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
    // The Match ID is a desktop-only detail: on a phone it cost a line on
    // every card (hidden below sm in 0259376). It must still be in the card.
    const matchId = page.getByText("Match ID fx_arsenal_chelsea", { exact: true });
    if (page.viewportSize()!.width >= 640) await expect(matchId).toBeVisible();
    else await expect(matchId).toBeHidden();
    await expect(matchId).toHaveCount(1);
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

    const phone = (page.viewportSize()?.width ?? 1280) < 768;
    expect(pictureStyle.backgroundImage).toContain("bankerai-accumulator-stadium.webp");
    expect(pictureStyle.animationName).toBe(phone ? "none" : "cinematic-page-camera");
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

  test("on a phone the preview fits the screen and prices read as fair odds", async ({ page }) => {
    // The top-selection cards were 56px wider than a 375px screen and cut off
    // "@ 1.18", which read as a bookmaker price (owner, 24 Nov 2026).
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/accumulator");
    await expect(page.getByRole("heading", { name: /Sign in to build accumulators/i })).toBeVisible({ timeout: 20_000 });
    const main = page.locator("main");
    // The preview arrives after the pool request; a day with no 75%+ pick
    // has none, so wait for it rather than sampling before it loads.
    const hasPreview = await page.getByText(/HIGHEST ESTIMATED CHANCE/i)
      .waitFor({ timeout: 15_000 }).then(() => true, () => false);
    if (hasPreview) {
      await expect(main.getByText(/^Fair \d+\.\d{2}$/).first()).toBeVisible();
      await expect(page.getByRole("link", { name: /Build with Silver/ })).toHaveAttribute("href", "/signup?next=/subscribe/silver");
    }
    await expect(main).not.toContainText(/@ \d+\.\d{2}/);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width).toBeLessThanOrEqual(375);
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

      // Still on phones, animated on wider screens (globals.css, 23 Nov 2026).
      const phone = (page.viewportSize()?.width ?? 1280) < 768;
      expect(pictureStyle.backgroundImage).toContain(route.asset);
      expect(pictureStyle.animationName).toBe(phone ? "none" : "cinematic-page-camera");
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

test.describe("Glass plan picker", () => {
  test("is a keyboard-operable radio group that picks the checkout plan", async ({ page }) => {
    await page.goto("/pricing");
    const group = page.getByRole("radiogroup", { name: "Continuing with" });
    await group.scrollIntoViewIfNeeded();
    await expect(group.getByRole("radio")).toHaveCount(3);
    const gold = group.getByRole("radio", { name: "Gold" });
    await expect(gold).toBeChecked();
    await gold.focus();
    await page.keyboard.press("ArrowRight");
    await expect(group.getByRole("radio", { name: "Diamond" })).toBeChecked();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(group.getByRole("radio", { name: "Silver" })).toBeChecked();
    // Checkout follows the picker (a signed-out reader may then be sent to
    // log in, with the plan carried in the return address).
    await page.getByRole("button", { name: "Choose Paystack" }).click();
    await page.getByRole("button", { name: "Continue with Paystack" }).click();
    await expect(page).toHaveURL(/silver/);
  });
});

test.describe("Top navigation", () => {
  // Every two-word label used to wrap at every desktop width up to 1920px,
  // making the bar 83px tall (rubric audit, 6 Nov 2026).
  for (const width of [768, 1024, 1440]) {
    test(`fits on one line at ${width}px`, async ({ page, isMobile }) => {
      test.skip(isMobile, "the desktop bar is not shown on phones");
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/pricing");
      const nav = page.getByRole("navigation").first();
      const box = await nav.boundingBox();
      expect(box!.height).toBeLessThan(76);
      const overrun = await nav.evaluate((el) => [...el.querySelectorAll("a, button")]
        .filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().width > 0)
        .some((e) => e.getBoundingClientRect().height > 50 || e.getBoundingClientRect().right > innerWidth));
      expect(overrun).toBe(false);
    });
  }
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

  test("phones: still scene and no per-card blur under the glass panel", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/track-record");
    await expect(page.locator(".cinematic-page-panel .card").first()).toBeVisible();
    const s = await page.evaluate(() => ({
      picture: getComputedStyle(document.querySelector(".cinematic-page-picture")!).animationName,
      atmosphere: getComputedStyle(document.querySelector(".cinematic-page-atmosphere")!).animationName,
      cardsWithBlur: [...document.querySelectorAll(".cinematic-page-panel .card")]
        .filter((c) => !["none", ""].includes(getComputedStyle(c).backdropFilter)).length,
    }));
    expect(s).toEqual({ picture: "none", atmosphere: "none", cardsWithBlur: 0 });
  });

  test("the pick list has Won and Lost tabs, and both totals stay in view", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/track-record");
    const tabs = page.getByRole("group", { name: "Filter results" }).getByRole("button");
    await expect(tabs).toHaveText([/^Won \([\d,]+\)$/, /^Lost \([\d,]+\)$/]);
    const list = page.getByRole("list", { name: "Every pick in the current filter" });
    const rows = list.getByRole("listitem");
    await expect(rows.filter({ hasText: /Won$/ }).first()).toBeVisible();
    await expect(rows.filter({ hasText: /Lost$/ })).toHaveCount(0);
    await tabs.nth(1).focus();
    await page.keyboard.press("Enter");
    await expect(tabs.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(rows.filter({ hasText: /Lost$/ }).first()).toBeVisible();
    await expect(rows.filter({ hasText: /Won$/ })).toHaveCount(0);
    await expect(tabs.nth(0)).toHaveText(/^Won \([\d,]+\)$/);
  });

  test("phones scroll the page, not a sideways table", async ({ page }) => {
    // The picks table sat in a sideways-scrolling box over 2,000px tall on a
    // phone, so diagonal swipes moved the table instead of the page.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/track-record");
    const list = page.getByRole("list", { name: "Every pick in the current filter" });
    await expect(list.getByRole("listitem").first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Every pick in the current filter" })).toBeHidden();
    const sideways = await page.evaluate(() => [...document.querySelectorAll("body *")]
      .filter((e) => {
        const cs = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        return r.height > 0 && /(auto|scroll)/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 2;
      })
      .map((e) => `${e.tagName}.${e.className}`));
    expect(sideways).toEqual([]);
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
    // Intro copy rewritten in 038fa83 when the Coach gained slips, rollovers
    // and match checks.
    await expect(page.getByText(/Ask for a slip at the odds you want/i)).toBeVisible();
    await page.goto("/privacy");
    await expect(page.getByText(/If you save Coach conversations/i)).toBeVisible();
    await expect(page.getByText(/If you use the signed-in Bet Tracker/i)).toBeVisible();
  });
});

test.describe("Theme toggle", () => {
  test("switching theme recolours the token-coloured logo", async ({ page }) => {
    // One inline SVG since the brand kit (9e8ef47), not a light and a dark
    // image: the ink takes --brand-dark in light mode and --brand-primary in
    // dark, and the gold dot stays put.
    await page.goto("/");
    const logo = page.locator(".brand-logo").first();
    const ink = logo.locator(".brand-logo-ink").first();
    const dot = logo.locator(".brand-logo-dot").first();
    await expect(logo.getByRole("img", { name: "BankerAI" })).toBeVisible();
    await expect(logo).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    const before = await page.evaluate(() => document.documentElement.classList.contains("light"));
    const [inkBefore, dotBefore] = await Promise.all([
      ink.evaluate((node) => getComputedStyle(node).fill),
      dot.evaluate((node) => getComputedStyle(node).fill),
    ]);

    await page.getByRole("button", { name: /Switch to (light|dark) mode/i }).click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(!before);
    await expect.poll(() => ink.evaluate((node) => getComputedStyle(node).fill)).not.toBe(inkBefore);
    expect(await dot.evaluate((node) => getComputedStyle(node).fill)).toBe(dotBefore);

    await page.getByRole("button", { name: /Switch to (light|dark) mode/i }).click();
    await expect.poll(async () => page.evaluate(() => document.documentElement.classList.contains("light")))
      .toBe(before);
    await expect.poll(() => ink.evaluate((node) => getComputedStyle(node).fill)).toBe(inkBefore);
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

test.describe("Team pages", () => {
  test("title names the next game, not 'Next Match and Form'", async ({ page }) => {
    // Team searches ranked 5-11 on page 1 and drew 1 click from ~350
    // impressions (Search Console, 8-21 Nov 2026) while the title never said
    // which match it was about.
    await page.goto("/predictions/tomorrow");
    const hrefs = await page.locator('a[href^="/predictions/"]').evaluateAll((as) =>
      as.map((a) => a.getAttribute("href") ?? "").filter((h) => /^\/predictions\/[a-z0-9-]+-vs-[a-z0-9-]+$/.test(h)));
    test.skip(hrefs.length === 0, "no fixtures listed for tomorrow");
    await page.goto(hrefs[0]);
    const teamLink = page.locator('a[href^="/predictions/team/"]').first();
    test.skip(await teamLink.count() === 0, "match page has no team link");
    await page.goto((await teamLink.getAttribute("href"))!);
    const title = await page.title();
    expect(title).not.toContain("Next Match and Form");
    expect(title).toMatch(/^.+ Prediction: (vs|at) .+ \(\d{1,2} [A-Z][a-z]{2,3}\)/);
  });
});

test.describe("Reading the numbers", () => {
  test("track record: percentages-held-up chart covers exactly the settled record", async ({ page }) => {
    await page.goto("/track-record");
    const chart = page.getByRole("list", { name: "Model's stated chance against how often those picks won" });
    await expect(chart.getByRole("listitem").first()).toBeVisible({ timeout: 20_000 });
    const counts = await chart.getByRole("listitem").evaluateAll((items) =>
      items.map((li) => Number((li.getAttribute("aria-label") ?? "").match(/of ([\d,]+)\./)?.[1]?.replace(/,/g, "") ?? NaN)));
    const settled = await page.locator("section[aria-labelledby=aggregate-heading]").evaluate((s) => {
      const m = (s.textContent ?? "").replace(/\s+/g, " ").match(/Settled\s*([\d,]+)/);
      return m ? Number(m[1].replace(/,/g, "")) : NaN;
    });
    // Unfiltered, so the bands must add up to the headline's won-or-lost count.
    expect(counts.every(Number.isFinite)).toBe(true);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(settled);
  });

  test("match predictor: a refused schedule offers a retry, and the match view cuts nothing off", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    let refuse = true;
    await page.route("**/fixtures?**", (route) => refuse
      ? route.fulfill({ status: 429, json: { error: "Rate limit exceeded" } })
      : route.fulfill({ json: {
        league: "E0", league_name: "Premier League", updated: new Date().toISOString(), count: 1,
        fixtures: [{ date: "2027-03-06T15:00:00Z", home: "Aston Villa", away: "Nott'm Forest", predictable: true }],
      } }));
    await page.route("**/predict", (route) => route.request().method() === "POST" ? route.fulfill({ json: {
      home: "Aston Villa", away: "Nott'm Forest", league: "E0",
      p_home: 0.44, p_draw: 0.23, p_away: 0.33, odds_home: 2.27, odds_draw: 4.35, odds_away: 3.03,
      lambda_home: 1.3, lambda_away: 1.2, most_likely_score: { home: 1, away: 1 }, top_scores: [{ h: 1, a: 1, p: 0.13 }],
      markets_locked: true, used_today: 1, daily_limit: 2, anonymous: true, already_counted: false,
      allowance_scope: "daily", allowance_league: null,
    } }) : route.continue());
    await page.goto("/predict");
    // The matches are asked for again once the leagues arrive, so let that settle.
    await expect(page.getByRole("radiogroup", { name: /Choose a league/i })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const failed = page.getByRole("alert").filter({ hasText: /couldn.t load the matches/i });
    await expect(failed).toBeVisible();
    await expect(page.getByText(/No scheduled fixtures/i)).toHaveCount(0);
    refuse = false;
    await failed.getByRole("button", { name: "Try again" }).click();
    await page.getByRole("button", { name: /Aston Villa v Nott'm Forest/ }).click();
    const odds = page.getByText("Model fair odds").locator("..");
    await expect(odds).toContainText(/Aston Villa\s*2\.27\s*Draw\s*4\.35\s*Nott'm Forest\s*3\.03/);
    for (const label of ["Aston Villa win", "Nott'm Forest win", "Premier League"]) {
      const cut = await page.getByText(label, { exact: true }).filter({ visible: true }).first().evaluate((el) => {
        for (let n: HTMLElement | null = el as HTMLElement; n && n.tagName !== "MAIN"; n = n.parentElement) {
          if (getComputedStyle(n).overflowX === "hidden" && n.scrollWidth > n.clientWidth + 1) return true;
        }
        return false;
      });
      expect(cut, label).toBe(false);
    }
  });

  test("track record: a refused refresh never reads as an empty record", async ({ page }) => {
    // 429 is what a busy shared address gets. It used to replace the
    // server-rendered record with "0 published, nothing graded yet".
    let refused = 0;
    await page.route("**/picks/history?**", (route) => {
      refused += 1;
      return route.fulfill({ status: 429, json: { error: "Rate limit exceeded" } });
    });
    await page.goto("/track-record");
    await expect.poll(() => refused).toBeGreaterThan(0);
    const record = page.getByRole("heading", { name: "Overall record" });
    const failed = page.getByRole("alert").filter({ hasText: /couldn.t load the record/i });
    await expect(record.or(failed)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByText(/No predictions have been graded yet/i)).toHaveCount(0);
    expect(refused).toBe(1);
  });

  test("picks and banker of the day explain the chance and the fair price in plain words", async ({ page }) => {
    await page.goto("/banker-of-the-day");
    const banker = page.getByText(/about \d+ in 10 picks like this win and \d+ lose/);
    if (await banker.count()) await expect(banker.first()).toContainText(/odds above \d+\.\d\d/);
    await page.goto("/picks");
    const reading = page.getByText(/in 10 (picks )?like this win/).first();
    await expect(reading).toBeVisible({ timeout: 20_000 });
  });
});

test.describe("Favourites with nothing on", () => {
  test("the feed is widened, says so, and links to the settings", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.route(/\/picks\?.*mode=upcoming/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), preferences_widened: "leagues" } });
    });
    await page.goto("/picks");
    await expect(page.locator(".picks-match-card").first()).toBeVisible({ timeout: 20_000 });
    const note = page.locator("[data-widened-feed]");
    await expect(note).toContainText("None of your favourite leagues has a pick right now");
    await expect(note.getByRole("link", { name: "Change your favourites" })).toHaveAttribute("href", "/settings");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});

test.describe("Our league record on picks", () => {
  test("one request serves every pick, and a failure says so and can be retried", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    let calls = 0;
    await page.route("**/leaderboard", (route) => ++calls === 1
      ? route.fulfill({ status: 502, json: {} })
      : route.fulfill({ json: { total: 0, correct: 0, rate: 0, per_league: [], per_bucket: [], source: "live" } }));
    await page.goto("/picks");
    await expect(page.locator(".picks-match-card").first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Our league records didn't load.")).toBeVisible();
    await expect(page.locator("[data-league-record]")).toHaveCount(0);
    await page.getByRole("button", { name: "Reload records" }).click();
    await expect(page.locator("[data-league-record]")).toHaveCount(await page.locator(".picks-match-card").count());
    await expect(page.locator("[data-league-record]").first()).toHaveText(/^No settled .+ picks yet$/);
    await expect(page.getByText(/It is not this pick's chance/)).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Compare every league" })).toHaveAttribute("href", "/leaderboard");
    expect(calls).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
});

test.describe("League tables on a phone", () => {
  test("points in view, no sideways table, labels pinned while scrolling", async ({ page }) => {
    // The full table is 760px wide; on a 375px phone it hid Pts behind an
    // unmarked sideways scroll and its labels scrolled away (owner, 23 Nov).
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/standings");
    const pts = page.locator("table th", { hasText: /^Pts$/ }).filter({ visible: true }).first();
    await expect(pts).toBeVisible({ timeout: 20_000 });
    const box = await pts.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);

    const sideways = await page.evaluate(() => [...document.querySelectorAll("body *")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.height > 0 && /(auto|scroll)/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 2;
      }).length);
    expect(sideways).toBe(0);

    // Scroll to the middle of the table; the labels stay under the header.
    const lastRow = page.locator("table").filter({ visible: true }).first().locator("tbody tr").last();
    await lastRow.scrollIntoViewIfNeeded();
    const pinned = await pts.boundingBox();
    expect(pinned!.y).toBeGreaterThanOrEqual(60);
    expect(pinned!.y).toBeLessThanOrEqual(80);
  });
});

test.describe("League table beside the prediction", () => {
  const club = (position: number, team: string, points: number) => ({
    position, team, points, played: 18, won: 12, drawn: 3, lost: 3,
    goals_for: 30, goals_against: 15, goal_difference: 15, form: ["W", "D", "L", "W", "W"],
  });
  const envelope = {
    league: "E0", name: "Premier League", country: "England", flag: "🏴", season: "2026-2027",
    updated: "2026-10-19", source: "reconstructed_results", provisional: true, note: "Reconstructed.",
    table: [club(1, "Arsenal", 42), club(2, "Leeds", 38), club(3, "Chelsea", 36)],
  };
  const url = "/predict?ctx=1&league=E0&leagueName=Premier+League&date=2026-10-21T19%3A45%3A00Z&home=Chelsea&away=Arsenal&source=picks";

  async function mock(page: import("playwright/test").Page, eloOnly = false) {
    await page.route("**/leagues", (route) => route.fulfill({ json: [
      { code: "E0", name: "Premier League", country: "England", flag: "🏴", has_fixtures: true, elo_only: eloOnly },
    ] }));
    await page.route("**/teams?**", (route) => route.fulfill({ json: ["Arsenal", "Chelsea"] }));
    await page.route("**/fixtures?**", (route) => route.fulfill({ json: {
      league: "E0", league_name: "Premier League", updated: "2026-10-20T12:00:00Z", count: 1,
      fixtures: [{ date: "2026-10-21T19:45:00Z", home: "Chelsea", away: "Arsenal", predictable: true }],
    } }));
    await page.route("**/team/form?**", (route) => route.fulfill({ status: 404, json: {} }));
    await page.route("**/h2h?**", (route) => route.fulfill({ status: 404, json: {} }));
  }

  test("compares both teams, opens the full table in place, and links there and back", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mock(page);
    // The first request fails: the card says so and can ask again.
    let calls = 0;
    await page.route("**/standings/E0", (route) => ++calls === 1
      ? route.fulfill({ status: 502, json: {} }) : route.fulfill({ json: envelope }));
    await page.goto(url);
    await expect(page.getByText("The league table didn't load.")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Try again" }).click();

    await expect(page.getByText("Arsenal are 2 places and 6 points above Chelsea.")).toBeVisible();
    const compare = page.getByRole("table", { name: "Chelsea and Arsenal in the Premier League table" });
    await expect(compare.getByRole("row", { name: /Position 3rd 1st/ })).toBeVisible();

    // Still there, once, beside the opened prediction, with no second request.
    await page.route("**/predict", (route) => route.request().method() === "POST" ? route.fulfill({ json: {
      home: "Chelsea", away: "Arsenal", league: "E0", model_kind: "domestic_model", calibrated: true,
      p_home: 0.25, p_draw: 0.27, p_away: 0.48, odds_home: 4, odds_draw: 3.7, odds_away: 2.08,
      top_scores: [], markets_locked: true, used_today: 1, daily_limit: 3, anonymous: true,
      already_counted: false, allowance_scope: "daily",
    } }) : route.continue());
    await page.getByRole("button", { name: "Show the prediction" }).click();
    await expect(page.getByRole("heading", { name: "Model prediction" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "League table" })).toHaveCount(1);
    await expect(page.getByText("Arsenal are 2 places and 6 points above Chelsea.")).toBeVisible();
    expect(calls).toBe(2);

    await page.getByText("See the full Premier League table").click();
    await expect(page.locator("tr[data-marked]")).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.getByRole("link", { name: "Open in League tables" }).click();
    await expect(page).toHaveURL(/\/standings\?league=E0&home=Chelsea&away=Arsenal/);
    await expect(page.locator("tr[data-marked]")).toHaveCount(2);
    await page.getByRole("link", { name: "Back to Chelsea v Arsenal" }).click();
    await expect(page).toHaveURL(/\/predict\?ctx=1/);
    await expect(page.getByRole("button", { name: "Show the prediction" })).toBeVisible();
  });

  test("our record in the league sits beside the match and stays once it is opened", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await mock(page);
    await page.route("**/standings/E0", (route) => route.fulfill({ json: envelope }));
    let calls = 0;
    await page.route("**/leaderboard/E0", (route) => ++calls === 1
      ? route.fulfill({ status: 502, json: {} })
      : route.fulfill({ json: {
        league: "E0", name: "Premier League", flag: "", correct: 231, n: 333, rate: 231 / 333,
        rated: true, min_sample: 5, avg_conf: 0.7,
      } }));
    // Two cards keyed alike could be duplicated or dropped on a league change.
    const keyWarnings: string[] = [];
    page.on("console", (m) => { if (m.text().includes("same key")) keyWarnings.push(m.text()); });
    await page.goto(url);
    await page.getByRole("button", { name: "Reload the record" }).click({ timeout: 15_000 });
    const record = page.getByText("231 of our 333 published Premier League picks were correct (69.4%).");
    await expect(record).toBeVisible();
    await expect(page.getByText(/not every Match Predictor result/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Compare every league" })).toHaveAttribute("href", "/leaderboard");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    await page.route("**/predict", (route) => route.request().method() === "POST" ? route.fulfill({ json: {
      home: "Chelsea", away: "Arsenal", league: "E0", model_kind: "domestic_model", calibrated: true,
      p_home: 0.25, p_draw: 0.27, p_away: 0.48, odds_home: 4, odds_draw: 3.7, odds_away: 2.08,
      top_scores: [], markets_locked: true, used_today: 1, daily_limit: 3, anonymous: true,
      already_counted: false, allowance_scope: "daily",
    } }) : route.continue());
    await page.getByRole("button", { name: "Show the prediction" }).click();
    await expect(page.getByRole("heading", { name: "Model prediction" })).toBeVisible();
    await expect(record).toHaveCount(1);
    expect(keyWarnings).toEqual([]);
  });

  test("a European tie shows each club in its own league", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.route("**/leagues", (route) => route.fulfill({ json: [
      { code: "UCL", name: "UEFA Champions League", country: "UEFA", flag: "🏆", has_fixtures: true, elo_only: true },
    ] }));
    await page.route("**/teams?**", (route) => route.fulfill({ json: ["Galatasaray", "Feyenoord"] }));
    await page.route("**/fixtures?**", (route) => route.fulfill({ json: {
      league: "UCL", updated: "2027-01-10T12:00:00Z", count: 1,
      fixtures: [{ date: "2027-01-19T17:45:00Z", home: "Galatasaray", away: "Feyenoord", predictable: true }],
    } }));
    const side = (league: string, name: string, position: number, team: string) => ({
      league, name, season: "2026-2027", updated: "2026-12-26", teams: 18, row: club(position, team, 40),
    });
    let calls = 0;
    await page.route("**/teams/domestic-tables?**", (route) => ++calls === 1
      ? route.fulfill({ status: 502, json: {} })
      : route.fulfill({ json: {
        home: side("T1", "Turkish Süper Lig", 1, "Galatasaray"), away: side("N1", "Eredivisie", 6, "Feyenoord"),
      } }));
    await page.goto("/predict?ctx=1&league=UCL&leagueName=UEFA+Champions+League&date=2027-01-19T17%3A45%3A00Z&home=Galatasaray&away=Feyenoord&source=picks");
    await page.getByRole("button", { name: "Try again" }).click({ timeout: 15_000 });

    await expect(page.getByText("Galatasaray are 1st of 18 in the Turkish Süper Lig. Feyenoord are 6th of 18 in the Eredivisie.")).toBeVisible();
    const compare = page.getByRole("table", { name: "Galatasaray and Feyenoord, each in their own league" });
    await expect(compare.getByRole("row", { name: /League Turkish Süper Lig Eredivisie/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByRole("link", { name: "Open the Eredivisie table" })).toHaveAttribute("href", "/standings?league=N1");
  });

  test("national teams have no league table, so none is asked for", async ({ page }) => {
    await mock(page, true);
    let asked = false;
    await page.route("**/standings/**", (route) => { asked = true; return route.fulfill({ status: 404, json: {} }); });
    await page.goto(url);
    await expect(page.getByRole("button", { name: "Show the prediction" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "League table" })).toHaveCount(0);
    expect(asked).toBe(false);
  });
});
