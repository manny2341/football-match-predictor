# Tennis data sources for BankerAI (current 28 September 2026)

## What genuinely free/open tennis datasets or APIs are available, and what can BankerAI lawfully use for training or prototyping?

### Takeaway

No comprehensive, genuinely open dataset with verified commercial reuse rights across ATP, WTA, Challenger and ITF was found. The useful zero-cost sources are either limited API tiers or expressly non-commercial/private-use datasets; a free download or free API key must not be treated as permission to train a commercial subscription product.

### Cited Findings

- Jeff Sackmann's Match Charting Project supplies point-by-point, shot-level data for more than 5,000 matches, but its repository license is CC BY-NC-SA 4.0. That makes it useful for isolated non-commercial research and schema experiments, not BankerAI's commercial model training without separate permission. — [Match Charting Project README](https://github.com/JeffSackmann/tennis_MatchChartingProject/blob/master/README.md)
- The previously prominent `JeffSackmann/tennis_atp` and `JeffSackmann/tennis_wta` repositories were not available at their former GitHub URLs on 28 September 2026; Sackmann's current public profile exposes Match Charting but not those repositories. Mirrors should not be assumed to carry provenance or commercial rights. — [Jeff Sackmann GitHub profile](https://github.com/JeffSackmann)
- Tennis-Data provides downloadable ATP results from 2000, ATP odds from 2001, WTA results from 2007 and current 2026 files updated weekly, but expressly reserves copyright and limits downloads to private individuals; it also prohibits commercial/data-training products built with automated collection. It is free-to-download, not open or commercially reusable. — [Tennis-Data data and usage notice](https://www.tennis-data.co.uk/data.php)
- Live Tennis API's academic dataset covers ATP, WTA, Challenger and ITF matches from 2023 and is offered under CC BY-NC 4.0 for non-commercial academic research. Its historical points before 12 October 2025 are reconstructed rather than live-observed. — [Live Tennis API academic dataset](https://livetennisapi.com/data/academic)
- Live Tennis API has a no-card free API tier with live/current matches, players and fixtures at 30 requests/minute and 100 requests/day, but no historical data, odds or WebSocket access. This is a rate-limited free tier, not an open dataset. — [Live Tennis API pricing](https://livetennisapi.com/pricing)
- Live Tennis API's service terms permit responses to be used in the customer's own apps/services but prohibit raw-feed/bulk republication and storage beyond what is reasonably necessary. They do not clearly grant commercial ML-training, indefinite historical retention, or post-termination model rights. — [Live Tennis API terms](https://livetennisapi.com/terms)
- BALLDONTLIE's free ATP and WTA tiers expose players, tournaments and rankings, while matches require a paid plan. Its terms are unusually explicit that permitted use includes commercial applications, redistribution within applications, and AI/model development, while prohibiting resale of raw unmodified data or a competing data service. — [ATP API documentation](https://atp.balldontlie.io/); [WTA API documentation](https://wta.balldontlie.io/); [BALLDONTLIE terms](https://www.balldontlie.io/terms.html)
- Sportradar's self-service trial lasts 30 days, permits 1,000 requests over a rolling 30-day period at 1 request/second, and usually contains the same real-world data as production, but its terms restrict trial use to internal, non-commercial testing/evaluation and prohibit public display or commercial exploitation. — [Sportradar account/trial documentation](https://developer.sportradar.com/getting-started/docs/your-account); [Sportradar terms](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions)

### Inferences

- For BankerAI, “open” should mean an explicit license allowing commercial use, model training, retention, derived outputs and publication—not merely anonymous download, a free API plan or a Creative Commons license containing `NC`.
- BALLDONTLIE is the only low-cost source found whose published terms explicitly contemplate commercial AI/model development. Even there, BankerAI should store only what is necessary, avoid exposing the raw feed, attribute as required, and preserve evidence of the terms in force when data was acquired.
- Non-commercial datasets can still be valuable in a physically/logically isolated research sandbox for adapter development and exploratory notebooks, provided neither the data nor trained weights/features enter the paid product.

### Gaps

- No official tour source offering a comprehensive, downloadable, commercially open ATP+WTA+Challenger+ITF corpus was verified.
- No current public license for the former `tennis_atp`/`tennis_wta` repositories could be verified because the canonical repositories were unavailable; BankerAI should not use mirrors without written provenance and rights.
- Live Tennis API's marketing discusses model training, but its legal terms do not expressly grant the long-term retention and commercial training rights BankerAI needs. Written clarification or a contract amendment is required.

## Which dependable paid sources cover ATP, WTA, Challenger, ITF, rankings, schedules/results, player statistics, withdrawals and odds?

### Takeaway

Sportradar is the strongest documented production backbone for official ATP/Challenger data and broad tour coverage, while Stats Perform is the official WTA data partner. Neither public offering solves current ITF World Tennis Tour coverage end to end, and no provider reviewed exposes a dependable structured injury-diagnosis feed; BankerAI should model withdrawals, walkovers and retirements as match-status facts rather than invent medical information.

### Cited Findings

- Sportradar's Tennis v3 API provides schedules, live scores, point-by-point timelines, match statistics, player profiles, world rankings, brackets and historical results, plus optional probabilities. Its documentation describes ATP and WTA coverage from Grand Slams through Challenger, UTR and team competitions. — [Sportradar Tennis overview](https://developer.sportradar.com/tennis/docs/tennis-ig-overview); [API reference overview](https://developer.sportradar.com/tennis/reference/overview)
- Sportradar's tier matrix labels ATP 1000/500/250/Finals/Challenger as official data with standard statistics and point-by-point coverage, while depth varies materially for WTA and lower-tier competitions. Customers are instructed to inspect the per-competition coverage matrix rather than infer coverage from the tour name. — [Sportradar coverage tiers](https://developer.sportradar.com/tennis/docs/tennis-ig-data-coverage-tiers)
- ATP announced that Tennis Data Innovations and Sportradar began an exclusive global partnership in December 2023 covering betting and media data rights for ATP Tour and ATP Challenger Tour events. — [ATP announcement](https://www.atptour.com/en/news/sportradar-atp-partnership-december-2023)
- Tennis Data Innovations is the ATP/ATP Media joint venture that manages and commercializes ATP tennis data across betting, media and performance markets. — [TDI official site](https://www.tennisdata.com/)
- Sportradar's current coverage documentation says ITF coverage is “up to 2024 only,” and its changelog says ITF World Tennis Tour coverage was removed from the Tennis API beginning in 2025. A current production design must therefore not assume Sportradar supplies ITF WTT. — [Sportradar coverage tiers](https://developer.sportradar.com/tennis/docs/tennis-ig-data-coverage-tiers); [coverage changelog](https://developer.sportradar.com/sportradar-updates/changelog/tennis-api-coverage-updates)
- The WTA identifies Stats Perform as its exclusive official data and live-video partner; Stats Perform markets official chair-umpire data, live shot-by-shot statistics and more than 5,500 live video matches to media, broadcasters and sportsbooks. — [Stats Perform WTA partnership page](https://www.statsperform.com/wta/)
- Sportradar's match lifecycle distinguishes `closed` results from merely `ended` ones and exposes `walkover`, `retired`, `defaulted`, `cancelled` and `abandoned`. It defines a walkover as withdrawal before play and a retirement as a player stopping during the match for injury or another reason. — [Sportradar match-status workflow](https://developer.sportradar.com/tennis/docs/tennis-ig-match-status-workflow); [Sportradar Tennis FAQ](https://developer.sportradar.com/tennis/reference/faq)
- BALLDONTLIE ATP and WTA are singles-only products. Each tour's GOAT plan is listed at $39.99/month and 600 requests/minute, adding match statistics, career statistics, head-to-head and betting odds; All-Star is $9.99/month at 60 requests/minute and adds matches. Its published products do not claim Challenger or ITF coverage. — [BALLDONTLIE ATP documentation](https://atp.balldontlie.io/); [BALLDONTLIE WTA documentation](https://wta.balldontlie.io/)
- BALLDONTLIE score webhooks may skip intermediate states and do not guarantee complete point-by-point delivery. Its terms describe the feed as aggregated from third parties, unaffiliated with leagues, best-effort and potentially delayed or out of order. It is therefore suitable for a shadow pipeline but not an official system of record. — [BALLDONTLIE webhooks](https://www.balldontlie.io/webhooks); [BALLDONTLIE terms](https://www.balldontlie.io/terms.html)
- Live Tennis API advertises ATP, WTA, Challenger and ITF coverage. Public plans are Basic $9.99/month (history/point-by-point, 60 requests/minute, 1,000/day), Pro $29.99/month (events, match-winner odds, bulk history, 300/minute, 10,000/day) and Ultra $99.99/month (live/shot-level statistics, WebSocket/webhooks, 600/minute, 500,000/day). — [Live Tennis API pricing](https://livetennisapi.com/pricing)
- Live Tennis API candidly documents uneven depth: ITF lacks several serve/stat fields available at ATP/WTA/Challenger level, while winners/unforced-errors data is partial historically and unavailable from 12 July 2026 onward. — [Live Tennis API reference](https://docs.livetennisapi.com/reference.html); [players and tournaments documentation](https://docs.livetennisapi.com/players-and-tournaments.html)
- Live Tennis API's odds endpoint is match-winner only and its documentation describes prediction-market prices rather than a broad licensed sportsbook consensus feed. Tick retention is 30 days. — [Live Tennis API odds documentation](https://docs.livetennisapi.com/tennis-odds.html)
- Live Tennis API operates on a best-effort, upstream-dependent basis without a public uptime guarantee, and its terms say the service is hosted in a single region. — [Live Tennis API terms](https://livetennisapi.com/terms)
- Sportradar's standard public terms make the negotiated Order Form controlling, generally frame the paid license around display on named properties, and require deletion of data, derivatives, extracts and compilations after termination unless otherwise agreed. Public pricing is not listed. — [Sportradar terms](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions)
- Sportradar's current stable API is v3; v2 enters reduced support on 31 March 2027 and will stop receiving corrections, coverage additions and bug fixes. — [Sportradar v2-to-v3 migration guide](https://developer.sportradar.com/tennis/reference/tennis-v2-v3-migration-guide)
- ITF regulations define schedules, draws, scores and in-match incidents as “Official Data” and contemplate ITF collection/supply/licensing directly or through an appointed third party. They do not expose a public commercial API or a blanket reuse grant. — [ITF World Tennis Tour regulations](https://www.itftennis.com/media/4270/itf-world-tennis-tour-regulations-amended-october-2020.pdf); [2026 ITF Juniors regulations](https://www.itftennis.com/media/15555/2026-itf-world-tennis-tour-juniors-regulations-1.pdf)

### Inferences

- **Best official production architecture:** procure Sportradar v3/TDI rights for ATP and Challenger; obtain an official WTA package from Stats Perform (or require a competing vendor to document its WTA authorization); and separately contract with the ITF or an ITF-authorized reseller for current World Tennis Tour data.
- **Injury policy:** ingest only provider-supplied schedule changes and status facts such as withdrawal, walkover, retirement, suspension and cancellation. A walkover or retirement is not proof of a particular diagnosis, so customer copy and model features should not infer one.
- **Odds policy:** use only a feed whose contract expressly permits storage and display in an informational subscription service. Never scrape bookmakers. Store provider, market, selection, timestamp, currency/format and whether the price is opening/current/closing so predictions remain auditable and free of look-ahead leakage.
- Public price is a poor proxy for production dependability. Official rights, correction feeds, status semantics, delivery redundancy, backfill, stable identifiers and a contractual SLA matter more than endpoint count.

### Gaps

- Sportradar and Stats Perform publish no usable production price card, quota/SLA, redistribution schedule or commercial ML-training grant. Those rights and costs require sales proposals and legal review.
- No current ITF World Tennis Tour commercial API or authorized reseller was identified from official public ITF pages. BankerAI should ask the ITF to name an authorized data partner rather than rely on an aggregator's marketing claim.
- No reviewed provider documented a comprehensive structured feed of player injuries and expected return dates. Withdrawal/retirement status is available; medical diagnosis and future availability are not reliably verified.
- BALLDONTLIE does not publicly specify historical depth, correction latency, schedule completeness, odds-vendor coverage or WTA 125 inclusion. These must be measured during trial ingestion.
- Live Tennis API's underlying upstream licensors and commercial ML rights are not disclosed in the public documentation. Its ITF coverage and source provenance require written confirmation.

## What should BankerAI use for its first tennis shadow pipeline?

### Takeaway

Start with separate BALLDONTLIE GOAT ATP and WTA subscriptions as a low-cost, rights-readable **main-tour singles shadow pipeline**, not as the eventual production ledger. In parallel, run a vendor/RFP and legal-rights process for official production feeds; keep Challenger/ITF and public predictions out of scope until coverage and rights are contracted.

### Cited Findings

- Two GOAT subscriptions are publicly priced at $39.99/month each ($79.98/month total) and provide ATP/WTA schedules/results, rankings, statistics, head-to-head and odds at 600 requests/minute, while the terms expressly permit commercial applications and AI/model development. — [ATP API documentation](https://atp.balldontlie.io/); [WTA API documentation](https://wta.balldontlie.io/); [BALLDONTLIE terms](https://www.balldontlie.io/terms.html)
- Each GOAT API advertises a 48-hour trial at 5 requests/minute, allowing BankerAI to verify schemas and observed coverage before paying. — [ATP API documentation](https://atp.balldontlie.io/); [WTA API documentation](https://wta.balldontlie.io/)
- BALLDONTLIE's own terms warn that live data may be delayed, incomplete or out of order and should not be the sole source for time-critical, financial or wagering decisions; its data is not represented as official tour data. — [BALLDONTLIE terms](https://www.balldontlie.io/terms.html)
- Sportradar can supply post-match corrections, detailed statuses and official ATP/Challenger data, but trial use is non-commercial and its production rights depend on a negotiated Order Form. — [Sportradar API overview](https://developer.sportradar.com/tennis/reference/overview); [Sportradar terms](https://developer.sportradar.com/sportradar-updates/page/terms-and-conditions)

### Inferences

- **Phase 0 — rights and schema (one week):** preserve copies of applicable terms; obtain written answers on training, retention and derived predictions; create provider-neutral IDs and immutable raw-event storage; represent `scheduled`, `live`, `ended`, `closed`, `walkover`, `retired`, `defaulted`, `cancelled`, `abandoned` and correction events explicitly.
- **Phase 1 — 30-day shadow:** ingest BALLDONTLIE ATP and WTA without exposing picks to subscribers or affecting the football ledger. Snapshot every feature at prediction time, prohibit post-kickoff/post-first-serve mutation, and grade only provider-confirmed completed results; void walkovers/cancellations according to a documented tennis settlement policy.
- **Suggested evidence gates before model work:** at least 99.5% fixture/result coverage for the specifically enabled main-tour competitions when compared with official public schedules; zero duplicate matches after ID reconciliation; zero feature timestamps later than prediction publication; 100% correct handling of sampled walkovers/retirements/cancellations; correction events applied idempotently; and a manually reviewed random sample of at least 100 matches. These are BankerAI engineering acceptance thresholds, not provider guarantees.
- **Phase 2 — model shadow:** establish time-aware backtests, calibration/Brier score and log-loss baselines, surface-specific evaluation, retirement/walkover exclusions, and a frozen pre-match feature snapshot. Do not publish “accuracy” until every displayed claim can be reconstructed from the tennis ledger under BankerAI's existing published-ledger principles.
- **Phase 3 — production procurement:** solicit quotes from Sportradar/TDI and Stats Perform and require the contract to grant ingestion, indefinite historical retention, model training/retraining, retained model/feature rights after termination, publication of derived predictions and aggregate performance, factual schedule/result/ranking display, odds use, correction/backfill access, attribution terms and service levels. Obtain a separate ITF-authorized agreement before enabling ITF WTT.
- **Optional comparison source:** Live Tennis API Pro can cheaply test Challenger/ITF schemas and coverage, but only after written confirmation of commercial training and retention rights; it should not become the source of record on the strength of public marketing alone.
- The first customer-facing tennis release should be deliberately narrow—named ATP/WTA singles competitions with verified data coverage—and should label source freshness and late withdrawals. Doubles, Challenger and ITF can follow only when provider coverage, data rights and grading rules pass the same ledger and observability gates.

### Gaps

- The exact competitions and historical seasons available through BALLDONTLIE cannot be guaranteed from public documentation and must be measured in the trial.
- Production quotes and proposed contract language from Sportradar/TDI, Stats Perform and any ITF-authorized provider are required before a final cost or provider decision.
- Jurisdiction-specific advice is required on whether displaying bookmaker odds or using odds as model features changes licensing, advertising or gambling-regulatory treatment in Nigeria or subscriber countries. BankerAI remains an informational prediction service and must not accept bets, hold stakes or settle wagers.
