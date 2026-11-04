# Safe product architecture for bookmaker booking codes

Research checked against official regulator, operator, consumer-protection, privacy and sportsbook-technology documentation on **28 September 2026**. This is product and engineering research, not a legal opinion. Nigerian state-specific gaming counsel and written regulator/operator confirmation are required before a public bookmaker integration.

## What legal and product boundaries separate information, affiliate referral, betslip transfer and bet placement?

### Takeaway

BankerAI can remain an information service while users select accountable predictions and copy a structured summary. An affiliate link is marketing; an officially supported prefilled betslip or booking code is a higher-risk facilitation step; accepting a stake, accessing an account or submitting a wager crosses the line into gambling execution and must remain out of scope.

### Cited Findings

- Lagos State's regulator says it licenses online sports betting, remote gaming, B2B providers and related activities, and its July 2026 notice states that a November 2024 Supreme Court judgment reaffirmed exclusive state jurisdiction over gaming operations. Operator legality is therefore jurisdiction- and time-specific, not established by a national brand name alone. — [LSLGA mandate](https://lslga.org/about/); [2026 B2B/provider notice](https://lslga.org/official-public-notice-to-all-licensed-gaming-operators-b2b-providers-and-financial-partners/)
- LSLGA says an institution must obtain an online sports-betting licence before commencing the business, and it publishes a dated register of operators licensed in Lagos. — [online sports-betting licence](https://lslga.org/osb/); [licensed-operator register](https://lslga.org/list-of-licenced-operators-by-lagos-state-lotteries-and-gaming-authority/)
- The UK Gambling Commission provides a useful, but not Nigerian-law-controlling, boundary example: merely advertising where to bet or publishing newspaper tips is not sufficient by itself to be a betting intermediary, while placing bets on behalf of third parties for payment or commission is treated as facilitating betting and requires the relevant licence. — [UKGC betting/intermediary guidance](https://www.gamblingcommission.gov.uk/licensees-and-businesses/guide/betting-advice-for-remote-non-remote-and-betting-intermediaries)
- BetKing's official help describes a booking code as an alphanumeric value created after a user builds selections; the recipient must later log in, load the code, confirm the selections, enter a stake and click “Proceed.” BetKing separately says a bet is valid only after it is accepted and a unique transaction code is issued. A booking code is therefore not itself proof that a bet exists. — [booking-code tutorial](https://www.betking.com/help/general-help/account-tutorials/getting-started/); [bet acceptance rules](https://www.betking.com/help/sports-help/general/)
- Betano Nigeria likewise describes its code as a way to load a previously shared set of selections; the recipient still chooses an amount and places the bet on Betano. — [Betano booking-code help](https://support.betano.ng/hc/en-gb/articles/31624131556509-Generate-and-Load-Booking-Codes-for-Placed-Bets)
- UK advertising rules treat gambling affiliate material as marketing, require it to be identifiable, socially responsible and not directed at under-18s, and place responsibility on the licensed operator for contracted affiliates. These are useful controls for a BankerAI contract even where they are not directly binding in Nigeria. — [ASA/CAP affiliate guidance](https://www.asa.org.uk/news/gambling-on-your-affiliates.html); [CAP gambling rules](https://www.asa.org.uk/type/non_broadcast/code_section/16.html); [UKGC affiliate guidance](https://www.gamblingcommission.gov.uk/licensees-and-businesses/guide/page/affiliates-or-third-parties)
- Nigeria's FCCPC summarizes the Federal Competition and Consumer Protection Act as requiring plain, understandable information, full disclosure of material facts and prices, and factually accurate, non-misleading marketing. — [FCCPC consumer rights](https://fccpc.gov.ng/consumers/consumer-rights-responsibilities/rights-responsibilities/)

### Inferences

- **Information-only:** users can select BankerAI ledger picks, view the underlying fixture/market/selection, and copy or share a factual summary. BankerAI supplies no stake, payout projection or bookmaker transaction. This is the safest build-now tier.
- **Affiliate redirect:** a generic or context-specific link to a currently licensed operator is advertising/referral. It needs a signed affiliate agreement, clear commission disclosure before the click, jurisdiction gating and responsible-marketing controls. A link must never imply endorsement, best odds or guaranteed availability unless the claim is supported.
- **Official prefilled slip or booking code:** an operator-generated code that transfers exact selections but leaves login, KYC, stake, odds acceptance and bet submission to the operator is materially safer than placement, but it still facilitates the route to gambling. Launch only through a documented official partner API and after Nigerian state-specific counsel/regulator review.
- **Bet placement:** BankerAI must never collect bookmaker credentials, session cookies, account identifiers used to transact, stakes or funds; invoke a place-bet endpoint; auto-accept changed prices; or act as the user's agent. This would break BankerAI's no-bets/no-stakes/no-settlement positioning and may require gambling/intermediary licensing.
- The same feature may fall into different legal categories by jurisdiction and implementation detail. Product labels such as “utility” or “information only” do not override what the software actually does.

### Gaps

- No Nigerian regulator publication was found that specifically classifies affiliate deep links, prefilled betslips or third-party booking-code generation. BankerAI needs written Nigerian gaming counsel advice and, preferably, LSLGA/other relevant state-regulator confirmation for the exact user flow.
- Public operator help pages explain consumer booking codes but do not establish that BankerAI has API, trademark, affiliate or distribution rights. Those rights require a signed operator agreement.
- State-by-state availability and licensing must be verified immediately before launch; a static list of “supported bookmakers” would become stale.

## What exact data mapping does a safe integration require?

### Takeaway

A selection name is not enough. A safe adapter must bind each BankerAI ledger pick to one exact operator fixture, market, outcome, line and time-bounded price revision, with an auditable confidence decision and no fuzzy generation when any identity is ambiguous.

### Cited Findings

- Sportradar's documented betslip model includes `event_id`, participants, start time, `selection_id`, `bet_offer_id`, `market_id`, market type, `outcome_id`, period, quote and status. — [Sportradar betslip documentation](https://docs.sportradar.com/personalization/api-reference/sports/betslips)
- Sportradar's sportsbook transaction schema identifies a selection with product, event, market and outcome IDs; when a market depends on a line such as total 2.5, a specifier is required even though it is optional at the generic schema level. — [Sportradar selection schema](https://docs.sportradar.com/transaction30api/api-description/ticket-json-format-description/ticket-placement-request)
- GR8's sportsbook documentation includes the unique outcome selection, displayed odds and a `dataVersion` used to detect whether front-end odds are delayed. It also represents whether the player accepted changed odds. — [GR8 bets API](https://docs.gr8-mts.com/SportbookAPI/s2s_api/mts/bets/)
- SportyBet's official code-loading page warns that odds or availability may change. Bet9ja's official live-betting terms say a removed or suspended selection is rejected and a changed price is rejected unless the customer has enabled acceptance of changed odds. — [SportyBet code loader](https://www.sportybet.com/int/m/code-hub/load-code?source=home); [Bet9ja live-betting rules](https://help.bet9ja.com/wp-content/uploads/2022/03/Live-Betting-Terms-Conditions-Version-20.pdf)

### Inferences

- Maintain a **canonical pick identity** independent of any bookmaker: `pick_ledger_id`, sport, competition/season, canonical fixture ID, UTC kickoff, normalized home/away participants, prediction market family, period, selection side, numeric line/specifiers and publication timestamp. Only already-published, pre-event, gradable picks may enter this flow.
- Store a versioned **bookmaker mapping** containing: operator and jurisdiction; partner/API version; operator fixture ID; operator participant IDs and displayed names; operator start time; market ID/type and period; selection/outcome ID; exact line/specifiers; price and format; odds/quote version or revision token; observed-at and valid-until timestamps; mapping method/confidence; licence/terms version; and operator status.
- The adapter generation request should contain only server-resolved selection references, an idempotency key and locale/jurisdiction. It must not accept operator IDs, prices, return URLs or partner identity from the client. API credentials remain server-side.
- The adapter response should return a normalized state (`ready`, `review_required`, `unsupported`, `temporarily_unavailable`), operator/region, official code or allowlisted partner URL, generated/expiry timestamps, provider request ID, the exact included selections, explicit rejected selections and current displayed prices. A response that omits a leg cannot be treated as success.
- Identity matching should use IDs first. When initially onboarding a mapping, corroborate normalized participants, competition, kickoff tolerance, home/away orientation, market family, period and line. Team-name similarity alone must never authorize code generation.
- Treat price as information captured at a time, not a promise. If a partner has no revision/expiry field, BankerAI should impose a short internal freshness window and require re-resolution before generation.
- Provider adapters should implement a narrow contract such as `capabilities()`, `resolveSelections()`, `quoteSelections()`, `createTransfer()` and `health()`. There should be no `login`, `account`, `stake`, `fund`, `placeBet` or `settle` method in the interface.

### Gaps

- Operator-specific IDs, maximum selections, compatible-market rules, expiry semantics and idempotency guarantees are not available in the public consumer help pages. They must come from official partner documentation and sandbox credentials.
- No public official booking-code API documentation was found for the Nigerian operator consumer sites reviewed. A technically discoverable web/mobile endpoint is not authorization to call it.
- The relationship between a sports-data provider's event ID and each bookmaker's internal fixture ID is operator-specific; a third-party odds ID is not automatically a valid bookmaker selection ID.

## How should mapping, market and expiry failures behave?

### Takeaway

The integration must fail closed and explain the exact leg-level reason. It must never silently change, drop, substitute or duplicate a selection, and it must never present an unverified string as a valid operator code.

### Cited Findings

- BetKing says it may refuse bets; suspended or closed selections can be void/invalid, the venue or home/away orientation can affect validity, and acceptance is established only by its unique transaction code. — [BetKing sports rules](https://www.betking.com/help/sports-help/general/); [BetKing general terms](https://www.betking.com/help/general-help/terms-and-conditions/general-terms-conditions/)
- SportyBet warns at code load that odds or availability may change, while Bet9ja documents rejection when a selection is removed/suspended or a price changes without user acceptance. — [SportyBet code loader](https://www.sportybet.com/int/m/code-hub/load-code?source=home); [Bet9ja live-betting rules](https://help.bet9ja.com/wp-content/uploads/2022/03/Live-Betting-Terms-Conditions-Version-20.pdf)
- Sportradar's documented generated-betslip endpoint returns only valid betslips when it cannot generate the requested count/length, illustrating why the consumer application must compare requested and returned selections rather than assume completeness. — [Sportradar betslip generation](https://docs.sportradar.com/personalization/api-reference/sports/betslips)

### Inferences

- **Price movement:** show “price changed” with old price, new price and timestamps; clear the previous confirmation; require the user to confirm the updated slip on the bookmaker. Do not auto-accept any price movement, and do not call the old price guaranteed.
- **Fixture mismatch:** block the leg and show the competing fixture details that failed comparison. Do not choose the nearest team-name match. Offer structured copy or a different supported operator.
- **Suspended/closed/missing market:** mark the leg unavailable and let the user explicitly remove it or stop. Never replace it with a related market or silently reduce an accumulator.
- **Regional or licence mismatch:** do not show the operator as available and do not redirect to a global domain. Show “not supported in your selected region” and retain the neutral copy/share fallback.
- **Duplicates and conflicts:** exact duplicate canonical selections may be deduplicated only with a visible notice; opposing outcomes in the same market, incompatible correlated selections and operator-disallowed same-event combinations must block generation. Rules must come from the partner capability contract, not BankerAI guesses.
- **Partial partner response:** default to abort. Present rejected legs and require the user to remove them and submit a new generation request; never label a smaller returned slip as the user's original selection set.
- **Code expiry or stale quote:** display expiry and freshness alongside the code. After expiry, disable copying the old code and perform a fresh resolve/quote/generate cycle. If the operator does not expose expiry, BankerAI must call it “generated at” and tell the user to verify availability on the operator, not invent a validity period.
- **Kickoff passed or moved:** block pre-match generation after the canonical/operator cutoff or when start times disagree beyond the approved tolerance. Do not convert a pre-match prediction into an in-play selection.
- **Timeout, rate limit or outage:** use bounded retries only where the partner documents safe idempotency; do not blindly retry code-creation POSTs. Fall back to structured copy with the explicit message “No bookmaker code was generated.”
- **Untrusted output:** allowlist partner hosts and validate response schemas, code length/character rules, region and selection count. A partner-returned URL must never be followed or displayed if its host is not configured server-side.

### Gaps

- Booking-code expiry rules and price-refresh behavior differ by operator and were not stated consistently in public documentation.
- Official partner error taxonomies, retry guarantees and maximum betslip constraints require sandbox/API agreements.
- Bookmaker rules can change after generation. BankerAI cannot guarantee eventual operator acceptance and must make the operator review step explicit.

## What is the safe provider-adapter contract and launch gate?

### Takeaway

Launch one operator and one jurisdiction only after a signed official partnership, verified licensing and an exact-selection sandbox/production test. Scraping, private endpoint replication, automated login and third-party “conversion APIs” without a documented chain of authorization are prohibited.

### Cited Findings

- Betfair states that its Sportsbook API is read-only and available only to licensed affiliate partners; its public Exchange API does not provide Sportsbook odds or Sportsbook bet placement. This demonstrates that “operator has an API” does not mean the capability is public or granted to any developer. — [Betfair Developer Program](https://support.developer.betfair.com/hc/en-us/articles/115003886731-Can-I-place-Sportsbook-bets-via-the-API)
- Sportingbet's official partner site describes its Sports API as a business-partner integration and directs interested website owners to its partner team. — [Sportingbet partner API](https://sportsapi.sportingbet.com/)
- LSLGA's 2026 notice expressly addresses licensed operators, B2B providers and financial partners, while its register provides dated operator licence periods. — [LSLGA B2B/provider notice](https://lslga.org/official-public-notice-to-all-licensed-gaming-operators-b2b-providers-and-financial-partners/); [LSLGA operator register](https://lslga.org/list-of-licenced-operators-by-lagos-state-lotteries-and-gaming-authority/)

### Inferences

- **Contract gate:** require a signed operator/authorized-platform agreement granting the precise API capability, fixture/market/odds use, booking-code or deep-link distribution, affiliate tracking, permitted territories, branding, support, rate limits, data retention, audit and termination rights. A reseller must provide written proof of authority from each operator.
- **Regulatory gate:** counsel must classify the exact flow in each enabled Nigerian state; verify the operator's current state licence; determine whether BankerAI needs approval/registration as an affiliate or B2B provider; and approve age, disclosure and responsible-use wording.
- **Security gate:** secrets in server-only storage; least-privilege keys; outbound hostname/IP allowlists; TLS; schema validation; timeouts; circuit breakers; replay/idempotency protection; key rotation; and operator-specific kill switches. Never accept or store bookmaker credentials or session cookies.
- **Correctness gate:** for a representative shadow window, require 100% agreement between requested and generated leg count; zero silent substitutions/omissions; zero fixture/market/line ambiguity; zero generation after cutoff; correct behavior for price change, suspension, moved fixture, regional mismatch, duplicates, expiry, partial response and outage. Manually inspect at least 100 generated transfers across supported market types before canary release.
- **Operational gate:** define latency/error SLOs from the partner contract; alert on mapping drift and selection-count mismatch; retain a runbook and contacts; test the kill switch; and degrade to copy-only without hiding the outage.
- **Product gate:** the operator page must make users review every selection, price and rule before they independently supply any stake or place anything. BankerAI should have no stake field, payout calculator, “accept all odds changes” control or success event called `bet_placed`.
- Start with one licensed operator, Nigeria/Lagos only if that is the cleared jurisdiction, pre-match football markets already supported by accountable BankerAI picks, and a small adult canary. Add operators independently; one adapter passing does not validate another.

### Gaps

- BankerAI has no evidenced official bookmaker partnership or official booking-code API contract in the material reviewed.
- Operator production SLA, sandbox availability, API security requirements, permitted affiliate language and logo rights are unknown until a proposal is obtained.
- It is unknown whether any operator will permit code generation from third-party predictions without additional regulatory/marketing review.

## What consent, responsible-use, audit, analytics and privacy controls are required?

### Takeaway

Treat the bookmaker step as age-restricted commercial influence, obtain only the consent actually needed, disclose commissions before transfer, and keep the audit trail technical and pseudonymous. Do not turn a convenience feature into a behavioral gambling profile.

### Cited Findings

- LSLGA states that persons under 18 must not participate in betting or gambling and identifies responsible gaming as part of its regulatory role. — [LSLGA homepage and responsible-gaming notice](https://lslga.org/); [LSLGA mandate](https://lslga.org/about/)
- SportyBet Nigeria's responsible-gaming page says gambling is for adults 18+, describes spending/time control, warns against chasing losses and provides self-exclusion. — [SportyBet responsible gaming](https://shop.sportybet.com/ng/help?nav=responsible-gaming)
- UK affiliate guidance says operators must prevent marketing to self-excluded customers and treat third-party marketing compliance as the operator's responsibility. It is a useful partnership control even where not directly binding in Nigeria. — [UKGC affiliate guidance](https://www.gamblingcommission.gov.uk/licensees-and-businesses/guide/page/affiliates-or-third-parties)
- Nigeria's data-protection authority describes the NDP Act as applying to organizations operating in Nigeria and to processing personal data of people in Nigeria. It lists fairness, purpose limitation, data minimization, storage limitation, accuracy, security and accountability as governing principles, and recognizes consent, contract, legal obligation, vital interest, public interest and legitimate interest as possible lawful bases. — [NDPC FAQs](https://ndpc.gov.ng/faqs/); [NDPC data principles](https://ndpc.gov.ng/our-data-privacy-policy/); [Nigeria Data Protection Act page](https://ndpc.gov.ng/download/nigeria-data-protection-act-2023)
- FCCPC says consumer marketing must be factually accurate and not misleading or deceptive, and that material facts and prices must be disclosed plainly. — [FCCPC consumer rights](https://fccpc.gov.ng/consumers/consumer-rights-responsibilities/rights-responsibilities/)
- CAP guidance says affiliate ads should be clearly identifiable, significant promotion conditions should be disclosed and gambling ads must not imply financial security or improved self-image. — [affiliate disclosure guidance](https://www.asa.org.uk/news/gambling-on-your-affiliates.html); [gambling marketing rules](https://www.asa.org.uk/type/non_broadcast/code_section/16.html)

### Inferences

- Place an **18+ confirmation and responsible-use notice** before the first bookmaker chooser/transfer action. BankerAI should not collect identity documents or bookmaker KYC data; the licensed operator remains responsible for account-level age/identity verification. Self-declaration is a product gate, not a claim of regulatory KYC.
- Provide a persistent preference to disable all bookmaker links/codes and suppress related notifications. Treat a user who opts out or identifies as self-excluded as ineligible for bookmaker prompts; do not try to recover engagement with urgency, bonuses or “come back” messages.
- Show a proximate disclosure such as: “Affiliate link — BankerAI may earn a commission if you register or use this operator. This does not change your price. Verify selections and current odds on the operator.” Do not rank operators by commission while describing the list as neutral or “best.”
- Responsible copy must say no outcome is guaranteed, odds/availability can change, users should never chase losses or spend more than they can afford, and help/self-exclusion is available at the operator. Avoid expected winnings, stake suggestions, countdown pressure, “banker/sure bet,” congratulatory loss-recovery language and social proof such as “X people placed this.”
- Use separate opt-in consent for non-essential affiliate attribution/personalized analytics. Record consent text/version, timestamp, purpose and withdrawal. A generic privacy-policy acceptance must not silently enable gambling marketing.
- Audit append-only: actor/service version, user pseudonym where needed, ledger pick IDs, operator/region, mapping revision, price revision/timestamp, requested/included/rejected leg hashes, partner request ID, outcome state, code hash (not necessarily plaintext), expiry and disclosure/consent versions. Never log raw IP addresses, credentials, account cookies, stakes, balances or funds.
- Keep generated code plaintext only as long as needed for immediate display/support; encrypt if short-term retention is contractually necessary, then delete while retaining a one-way audit hash. Booking codes are shareable capabilities even if they are not account passwords.
- Useful aggregate metrics are chooser opens, eligible mappings, mapping failure reason, generation success, stale-price rate, expiry, copy/redirect and provider latency. Do not infer that a click is a placed bet, calculate “conversion” to gambling without official consented data, or join selection behavior to sensitive marketing profiles.
- Execute a data-protection impact/risk assessment, vendor DPA, retention schedule, cross-border transfer review and data-subject-rights workflow before sharing any stable user identifier with an operator.

### Gaps

- State regulator rules for affiliate disclosures, self-exclusion synchronization and age-gating by non-operator prediction services were not found in public guidance.
- The lawful basis and cross-border-transfer mechanism depend on the selected operator, analytics stack, hosting locations and exact fields shared.
- BankerAI cannot know an operator's self-exclusion status without a lawful, contractually supported signal; local opt-out must therefore work independently.

## What useful feature can ship without an official booking-code API?

### Takeaway

Ship a **copy/share pick list**, not a simulated booking code: a transparent, structured summary of selected BankerAI picks plus an optional generic link to a currently licensed operator. It is useful immediately and does not depend on undocumented bookmaker endpoints.

### Cited Findings

- Official operator help pages show that booking codes are generated within the operator's own selection flow and then loaded back into that operator for user review, stake entry and submission. — [BetKing booking flow](https://www.betking.com/help/general-help/account-tutorials/how-to-book-a-bet/); [Betano booking-code flow](https://support.betano.ng/hc/en-gb/articles/31624131556509-Generate-and-Load-Booking-Codes-for-Placed-Bets)
- SportyBet expressly warns on its code-loading page that odds or availability may change. — [SportyBet code loader](https://www.sportybet.com/int/m/code-hub/load-code?source=home)
- FCCPC requires accurate, non-misleading marketing and plain disclosure of material facts. — [FCCPC consumer rights](https://fccpc.gov.ng/consumers/consumer-rights-responsibilities/rights-responsibilities/)

### Inferences

- Build a user-controlled “Select picks” tray containing only eligible, already-published `picks_history` entries. Each row should show fixture, competition, local and UTC kickoff, market, exact selection/line, prediction publication time and BankerAI pick ID. If licensed odds are shown, label provider and captured-at time; otherwise omit odds.
- The primary no-API action should be **Copy pick list** or **Share pick list**. The copied text should begin “BankerAI prediction summary — not a bookmaker booking code,” list every leg explicitly, and end “Verify fixture, market, line, current price and availability with your licensed operator before making any independent decision.”
- Offer accessible plain text and a share card/QR that resolves to a BankerAI read-only selection page. The page must not resemble an operator coupon, invent an alphanumeric “code,” use unlicensed bookmaker logos or claim the selections have been matched to an operator.
- An optional operator button may open the operator's generic official homepage through a signed affiliate link after age, jurisdiction and disclosure gates. Without an official prefill contract, the user manually recreates the selections. Label the button “Open operator,” not “Generate code,” “Load betslip” or “Place picks.”
- If a partner API later becomes available, the same selection tray can expose a separate `Generate official [operator] code` action only when all legs resolve exactly. The fallback remains available whenever the adapter is unsupported, stale or down.
- The copy/share feature must preserve existing BankerAI ledger invariants: no accumulator-pool pick enters public hit-rate history, no post-kickoff pick is transferable, no change to prices/tier allowances, and no performance or ROI claim that is not reconstructible from settled ledger rows.

### Gaps

- User research is needed to determine whether plain text, a read-only share page or QR transfer is most useful without encouraging unsafe copy-chains.
- Counsel should review whether generic operator links plus commission transform the surface into regulated/approved gambling advertising in each enabled state.
- Bookmaker names, logos and availability claims require current evidence and trademark/affiliate permission before appearing in the chooser.
