# BetKing Nigeria partnership and private booking-code/betslip API

**Research cut-off:** 28 September 2026  
**Scope:** A practical, contract-first route for BankerAI, an informational prediction service that does not place bets, accept stakes, custody funds, collect bookmaker credentials, or automate bookmaker accounts.  
**Method:** Official BetKing, KingMakers/affiliate, Betagy, LSLGA and NDPC sources only. All URLs were checked on 28 September 2026.

## Key Question 1 — What official channels exist, and what does the affiliate application require?

### Takeaway

The verified public entry point is the BetKing Nigeria affiliate page, which sends applicants to the KingMakers Affiliates registration portal. The affiliate process is for traffic acquisition, tracking links and commission; it is the right place to establish a commercial owner, but it is not an API application. The most useful published follow-up address is `affiliates@betking.com`. BetKing also publishes general customer-support channels and a legal-notice address, but neither is presented as a technology-partnership sales desk.

### Cited Findings

- BetKing's official affiliate page says applicants complete a short application, receive marketing material and can earn a publicised 25% commission. Its **JOIN** button leads to `affiliates.kingmakers.tech/account/register`. ([BetKing affiliate page](https://www.betking.com/l/affiliates/))
- The public BetKing affiliate terms identify the programme operator as SV Gaming Limited, RC1419108, at 29 Pade Odanye Close, off Alhaji Jimo Close, Adeniyi Jones, Ikeja, Lagos. They say the agreement starts only after BetKing approves the application by email, may be refused at BetKing's discretion, and requires compliance/KYC onboarding. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))
- The current KingMakers registration portal makes a Nigerian TIN mandatory for KYC and payment, regardless of the applicant's residence, and allows further KYC documents to be requested. It also collects the applicant's name, company name, address, contact details and payment details under the portal privacy notice. ([KingMakers Affiliates registration and terms](https://affiliates.kingmakers.tech/account/register))
- The applicant warrants that it is legally able to contract, owns the necessary rights/licences/permits to promote BetKing, and will comply with applicable promotion laws. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))
- The programme supplies approved tracking links and marketing material, attributes referred customers, and pays revenue-share or, only when agreed in an insertion order, CPA. This describes acquisition attribution rather than product/API access. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))
- Published marketing restrictions include: Nigeria-resident traffic; no under-18 targeting; no spam, fraud or self-referral; no implication that BankerAI is BetKing; no unapproved BetKing/KingMakers trademark use; and no email, SMS, native or other direct marketing without advance written approval. Promotions must show 18+, a responsible-gambling message and the prescribed responsible-gambling link, and must not present gambling as income or a way to pay debts. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))
- The current registration portal publishes `affiliates@BetKing.com` for affiliate payment disputes and `legal@kingmakers.com` for contractual termination notice. The latter is evidence of a legal-notice route, not a published sales or developer-support address. ([KingMakers Affiliates registration and terms](https://affiliates.kingmakers.tech/account/register))
- BetKing's official contact page publishes 24/7 live chat, call-centre numbers `02018885464` and `02013307247`, and a customer-service email link; other current official help pages spell the address as `cs@betking.com`. ([BetKing contact page](https://m.betking.com/en-ng/help-centre/contact-us), [BetKing current games terms](https://m.betking.com/en-ng/help-centre/terms-and-policies/games-rules-and-terms-and-conditions))
- The public retail-agent application is for operating BetKing shops and associated retail infrastructure. It is a different programme and is not the appropriate route for BankerAI's software integration. ([BetKing agent page](https://www.betking.com/become-an-agent/))

### Inferences

- Submit the affiliate application under BankerAI's legal entity and live production domain, then email `affiliates@betking.com` with the application reference. Ask the affiliate team to own the commercial discussion and introduce the BetKing/KingMakers sportsbook product or integrations team.
- Do not describe affiliate approval as API approval. Require a separate API/data licence, security approval, and written authorisation for every BetKing brand, link, odds and code surface BankerAI will expose.
- Use customer support only to verify the current routing if the affiliate team does not respond; do not send architecture secrets, credentials or commercial terms over consumer live chat.
- Use `legal@kingmakers.com` after a business sponsor is assigned, for NDA/DPA/API addendum and contract notices. The published terms do not establish it as a partnership intake mailbox.

### Gaps

- The public form does not publish an exhaustive, static list of upload fields before onboarding. Beyond the expressly required Nigerian TIN and KYC, BankerAI should expect BetKing to request further corporate, ownership, banking and source-of-traffic evidence.
- No official BetKing or KingMakers page found in this review publishes a dedicated Nigeria technology-partnership, B2B sales, media-partnership or API-sales email.
- The KingMakers registration page contains material contradictions: it begins with BetKing/Nigeria and requires a Nigerian TIN, but later defines new customers as South African residents, uses South African rand and South African governing law. The separate BetKing Nigeria affiliate terms instead specify Nigeria, naira and Nigerian law. BankerAI should not accept or integrate against the portal wording until BetKing supplies a corrected Nigeria-specific insertion order and confirms the contracting entity and governing terms in writing. ([KingMakers portal terms](https://affiliates.kingmakers.tech/account/register), [BetKing Nigeria affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))
- The portal privacy notice names Palsar Capital Limited/Raven of Glassworks in Manchester as administrator/data controller and still carries a 2018 effective date. Ask who will actually receive BankerAI's application data, which entity contracts and pays, what cross-border transfers occur, and which current privacy terms control. ([KingMakers Affiliates registration and privacy terms](https://affiliates.kingmakers.tech/account/register))

## Key Question 2 — Is there a public booking-code/betslip API or sandbox?

### Takeaway

There is **no verified public, self-service BetKing affiliate API or sandbox application that accepts event/market/outcome identifiers and returns a prefilled betslip or booking code**. BetKing documents booking-code creation only as a consumer website workflow. A BetKing-hosted Betagy B2B API landing page exists, but it targets sportsbook-platform customers and its documentation is access-controlled; the public page does not claim an affiliate booking-code endpoint. Therefore BankerAI must request contract-gated access rather than implement against browser calls or inferred private endpoints.

### Cited Findings

- BetKing's consumer instructions say an anonymous visitor chooses markets, adds selections to the betslip and clicks **Book** to generate an alphanumeric code for later use. ([BetKing “How To Book A Bet”](https://www.betking.com/help/general-help/account-tutorials/how-to-book-a-bet/))
- BetKing says a user later logs in, enters the booking code, confirms the selections, chooses a stake, and clicks **Proceed**. This separates code creation from actual bet submission. ([BetKing “Getting Started”](https://desktopcdn.betking.com/help/general-help/account-tutorials/getting-started/))
- BetKing's sports rules say a bet is valid only after BetKing accepts it and issues a unique transaction code; a booking code is therefore not evidence that a wager has been placed or accepted. ([BetKing sports rules](https://www.betking.com/help/sports-help/general/))
- BetKing also operates consumer-facing Code Zone, where users can browse booking codes and add/edit their selections in the BetKing betslip. The page does not document external creation or API access. ([BetKing Code Zone](https://www.betking.com/help/general-help/code-zone/))
- A BetKing-hosted page describes the **Betagy Sportsbook API** as a system for potential Betagy customers integrating their own systems and building customised sportsbook interfaces for their clients. Its documentation link (`/Help`) returned HTTP 401 when checked, so the technical documentation is gated. Neither the public landing page nor the gated link exposes a self-service BetKing booking-code/sandbox application. ([Betagy Sportsbook API landing](https://sportsapicdn-desktop.betking.com/), [gated documentation link](https://sportsapicdn-desktop.betking.com/Help))
- The affiliate terms cover tracking links, marketing material, referred-customer attribution and commission. They do not grant market-data, odds-display, betslip, booking-code, brand-embedding or API rights. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))

### Inferences

- The Betagy page is evidence that KingMakers/BetKing has a contract-gated B2B integration path, not evidence that its endpoints are licensed to affiliates or suitable for booking-code generation. Ask the affiliate/commercial owner whether the request belongs with BetKing's sportsbook integrations team, Betagy, or another platform vendor.
- Until a signed agreement and issued credentials exist, BankerAI should offer only a bookmaker-neutral copy/share list of its already-published picks. It must not scrape BetKing, replay browser requests, inspect private endpoints, simulate customer sessions, collect customer credentials, or claim codes are live.
- Even with API approval, BankerAI should create only an **unplaced** slip/code. The customer must move to BetKing, authenticate and satisfy BetKing's age/KYC/geolocation controls, review current selections and prices, choose their own stake, and submit directly to BetKing.

### Gaps

- The public Betagy page does not reveal endpoint coverage, booking-code support, authentication, prices, quotas, territories, sandbox availability, service levels or commercial terms.
- No official source reviewed publishes a supported query format for preloading a BetKing selection via an affiliate deep link. A tracking link must not be assumed to preload selections.
- BetKing must confirm whether it can return a booking code without a stake, and whether the consumer UI's apparent stake field is technically or contractually required at code creation.

## Key Question 3 — What is the correct first contact and escalation path?

### Takeaway

Run two linked but separately approved workstreams: (A) affiliate/commercial attribution and (B) private sportsbook integration. The affiliate application is the public front door; the technology request should be sent immediately afterward and must ask for a named internal owner. Do not begin implementation until the Nigeria-specific contracts, sandbox and rights are explicit.

### Cited Findings

- BetKing's affiliate page presents the KingMakers application as the official partner intake flow. ([BetKing affiliate page](https://www.betking.com/l/affiliates/))
- Affiliate membership becomes effective only after written approval; the company may request KYC and may refuse an application. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))
- The affiliate agreement makes the insertion order the commercial instrument and says it prevails in case of conflict. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))
- As of the research date, the Lagos State regulator's public register lists SV Gaming Limited/BetKing for online sports betting/online casino with a licence period of 25 October 2025 through 24 October 2026. The expiry is close enough that current status should be reconfirmed before production launch. ([LSLGA licensed-operator register](https://lslga.org/list-of-licenced-operators-by-lagos-state-lotteries-and-gaming-authority/))

### Inferences

**Recommended sequence**

1. **Prepare before applying.** Incorporate/identify the BankerAI contracting entity; obtain Nigerian TIN and company bank details; make the production domain, privacy notice, terms, responsible-use page, support contact and 18+ gating reviewable; prepare a one-page product/data-flow diagram.
2. **Submit the official affiliate application.** Use the legal entity, disclose every BankerAI domain/app and every intended traffic channel, and describe BankerAI accurately as paid informational football predictions with a pre-kickoff public ledger—not a bookmaker or account-automation tool.
3. **Send the technology request the same day.** Email `affiliates@betking.com` with the application ID and subject: **“BankerAI × BetKing Nigeria — approved unplaced booking-code / prefilled-betslip API pilot.”** Ask for the named affiliate manager plus introduction to sportsbook product/integrations/B2B engineering.
4. **Follow up through the public channel.** If there is no acknowledgement after five business days, reply once and use BetKing's official live chat or `cs@betking.com` only to confirm the current affiliate/business routing. Ask support to forward the case; do not ask support for credentials.
5. **Commercial/technical discovery.** Demonstrate the product and data flow. Confirm whether BetKing or Betagy owns the interface. Request NDA before receiving non-public documentation.
6. **Contract the two workstreams separately.** Obtain a Nigeria-specific affiliate insertion order for attribution/commission and a distinct data/API/brand agreement or addendum. Add a DPA if any personal or attributable referral data is exchanged.
7. **Sandbox and acceptance.** Test only against issued sandbox/demo credentials and documented endpoints. Run mapping, repricing, suspension, partial-slip, expiry, idempotency, quota, failure and audit-log tests.
8. **Written go-live approval.** Require BetKing sign-off on domain/app, screenshots and copy, 18+/responsible-use treatment, territorial targeting, links, logo/brand usage, data retention, monitoring, support/escalation and production credentials.
9. **Verify licence status at launch and continuously.** The currently published Lagos entry expires on 24 October 2026. Production should fail closed for territories whose current operator/affiliate permissions cannot be confirmed.

**Stage gates**

- **Gate 0 — no outreach:** no BankerAI legal entity/TIN, live policies or accurate product/data-flow pack.
- **Gate 1 — no technical disclosure:** no application reference or accountable BetKing commercial owner.
- **Gate 2 — no implementation:** no NDA, private documentation, sandbox credentials and written confirmation that the endpoint is approved for this use.
- **Gate 3 — no production:** no signed Nigeria-specific insertion order, API/data/brand rights, DPA/retention terms where applicable, security review and acceptance evidence.
- **Gate 4 — no traffic:** operator/territory licence or contract not current; API health or quote freshness not within contract; responsible-use/18+ presentation missing; code cannot be reconciled to the published BankerAI pick.

### Gaps

- BetKing publishes no response-time promise for affiliate or technology-partnership enquiries.
- No official page identifies the current sportsbook product/integrations lead. The named handoff must come from BetKing/KingMakers, not from employee directories or social-media speculation.
- Affiliate approval does not resolve whether Nigerian gaming/advertising rules permit this precise generated-code flow. BankerAI should obtain Nigerian gaming/advertising counsel and BetKing compliance approval for the intended screens, copy, targeting and commercial model.

## Key Question 4 — What exactly should BankerAI request?

### Takeaway

Ask for a deliberately narrow, server-to-server **read + create-unplaced-slip** integration. The request should make prohibited capabilities explicit and should ask BetKing to return enough identifiers, timestamps and validation detail for BankerAI to prove what it showed without representing a booking code as an accepted bet.

### Cited Findings

- BetKing's published workflow keeps final authentication, stake entry, selection confirmation and **Proceed** on BetKing. ([BetKing “Getting Started”](https://desktopcdn.betking.com/help/general-help/account-tutorials/getting-started/))
- BetKing reserves the right to reject a bet, and validity begins only when BetKing accepts it and issues a transaction code. ([BetKing sports rules](https://www.betking.com/help/sports-help/general/))
- Affiliate tracking and logo/marketing-material use are controlled by BetKing, and material or links may not be modified without prior written authorisation. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/))

### Inferences

**Exact capability request**

1. **Catalog/read API** for Nigeria-available pre-match sports events, competitions, start times, event status, market IDs, market names, outcome IDs, selection names, line/specifier values, current decimal odds, suspension state, and price/version timestamp.
2. **Create-unplaced-slip API** accepting only stable BetKing identifiers: `event_id`, `market_id`, `outcome_id`, line/specifier, the odds/version BankerAI displayed, a BankerAI request/correlation ID, and an idempotency key.
3. **Response contract** returning a short-lived booking code and/or approved prefilled-betslip deep link; normalised accepted legs; latest price and quote/version time; code/link expiry; rejected, suspended, changed or unmapped legs with machine-readable reasons; BetKing request ID; and an explicit `unplaced` state.
4. **No transaction authority:** no customer login, account, wallet, balance, deposit, withdrawal, stake submission, bet placement, confirmation, cash-out or settlement endpoint; no customer credentials or tokens; no way for BankerAI to bypass BetKing age, identity, location, affordability/responsible-gambling or fraud controls.
5. **Customer handoff:** BetKing must own login/KYC, current-price acceptance, stake choice, final confirmation and issuance of the transaction code. BankerAI will label its output “unplaced booking code” and will not know or claim whether the user later wagered unless a separately approved, privacy-compliant aggregate attribution feed says so.

**Commercial, legal and operational questions to include**

- Is this capability delivered by BetKing, KingMakers, Betagy or another contracted platform? Who is the contracting entity, data controller/processor, licensor and technical support owner?
- Is a sandbox/demo tenant available, and can it exercise repricing, suspension, partial rejection, event cancellation, code expiry, duplicate requests and rate-limit errors without real-money betting?
- What authentication is supported (for example signed server credentials, mTLS and/or IP allowlisting), and what are the key-rotation, incident and revocation processes?
- What are the per-second/daily quotas, concurrency limits, timeout/retry rules, idempotency window, maximum legs, supported sports/markets, pre-match cutoff, code lifetime and planned-maintenance rules?
- What uptime/freshness SLO or SLA, status page, incident channel, support severity matrix, response targets, changelog, versioning and deprecation notice are offered?
- What Nigeria/state territorial restrictions apply? Must BankerAI suppress the feature outside approved states or for users whose eligibility BetKing cannot establish?
- May BankerAI display BetKing odds, names, marks and booking codes beside paid predictions? Ask for logo files, brand rules, approved disclosure/call-to-action, screenshots approval and revocable rights in web, PWA, email, push and social surfaces.
- Can affiliate attribution survive the code/deep-link flow? Request the approved tracking parameters, attribution window, postback or aggregate report, duplicate/fraud rules, reconciliation fields, revenue-share/CPA terms, tax treatment and dispute process. Do not append unapproved parameters.
- What user/referral data will each party receive? Request the minimum dataset, purposes, retention/deletion periods, security controls, subprocessors, breach notice, data-subject handling, cross-border transfer terms and DPA roles.
- Ask for an auditable kill switch and immediate notification when market mapping, territorial permission, licence, contract or responsible-gambling rules change.

**Suggested first email**

> **Subject:** BankerAI × BetKing Nigeria — approved unplaced booking-code / prefilled-betslip API pilot  
>  
> Hello BetKing Affiliates,  
>  
> BankerAI has submitted affiliate application **[ID]** for **[legal entity, RC/TIN]** and operates **[domain]**. We are a paid informational football-prediction service for Nigerian adults. We publish selections before kickoff and maintain a settled public results ledger. We do not accept or place bets, hold stakes, access customer accounts, collect bookmaker credentials, or automate wagering.  
>  
> We are seeking a separately approved, server-to-server pilot that lets us (1) read BetKing's Nigeria event/market/outcome IDs and timestamped prices, and (2) create an **unplaced** booking code or prefilled BetKing betslip from stable IDs. The user would leave BankerAI, authenticate and complete BetKing's checks, review current selections/odds, choose a stake and submit directly to BetKing. We require no account, wallet, stake, placement, cash-out or settlement capability.  
>  
> Please introduce the BetKing/KingMakers sportsbook product or integrations owner and confirm whether this is handled through BetKing, Betagy or another B2B team. We would like an NDA, private documentation, sandbox credentials, event/market/outcome catalogue, unplaced-slip/code endpoint, price/version timestamps, expiry and rejection rules, deep-link and affiliate attribution method, Nigeria territorial and branding rights, rate limits/SLA, security onboarding, DPA/data-retention terms, and a Nigeria-specific commercial/API agreement.  
>  
> Attached: company/KYC pack, product deck, data-flow/security diagram, live policies, traffic profile, responsible-use controls and proposed UX.  
>  
> Regards,  
> **[name, title, company, phone, email]**

### Gaps

- Only BetKing can confirm the supported identifiers and exact request/response schema. Do not encode the illustrative field names above before receiving official documentation.
- It is unknown whether the platform can preserve affiliate attribution when a booking code is created on one device and loaded on another. Require a documented answer and reconciliation test.
- It is unknown whether prices or markets may be republished to paying BankerAI subscribers. That right must be explicit; API access alone is not sufficient.

## Key Question 5 — What evidence should BankerAI prepare?

### Takeaway

Prepare a diligence pack that makes BankerAI easy to approve: verified corporate ownership and tax identity, a narrowly scoped architecture, enforceable privacy/security controls, responsible-use and age-targeting controls, a transparent prediction ledger, and a clear compliance ownership matrix. Treat gaming/advertising classification, state-by-state scope, tax, privacy role and contract language as counsel/accountant questions—not engineering assumptions.

### Cited Findings

- The affiliate terms require KYC/AML/anti-bribery onboarding, legal authority to contract, and the rights/licences/permits needed to market BetKing; they also allow further compliance documents to be requested. ([BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/), [KingMakers registration terms](https://affiliates.kingmakers.tech/account/register))
- BetKing's current privacy notice names SV Gaming Ltd/BetKing as controller for its services, lists fraud/KYC/AML and partner processing, states it does not knowingly process under-18 users, and was last updated 30 January 2026. ([BetKing privacy notice](https://www.betking.com/help/general-help/terms-and-conditions/privacy-policy/))
- The Nigeria Data Protection Commission publishes controller/processor registration and breach-reporting services and enumerates data-subject rights under the Nigeria Data Protection Act. ([NDPC homepage](https://www.ndpc.gov.ng/), [NDP Act page](https://www.ndpc.gov.ng/ndp-act-2023/))
- NDPC's published guidance designates certain controllers/processors of major importance, including by processing scale and type, and NDPC says registration/audit obligations depend on category. BankerAI should assess its actual status with qualified Nigerian privacy counsel or a licensed DPCO rather than assume an exemption. ([NDPC registration guidance](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf), [NDPC FAQs](https://ndpc.gov.ng/faqs/))
- BetKing's responsible-gaming page provides controls and safer-gambling guidance, including taking breaks, account closure and self-exclusion. ([BetKing responsible gaming](https://www.betking.com/help/general-help/terms-and-conditions/responsible-gaming/))
- The Lagos regulator directs users and partners to confirm that an operator is currently licensed and maintains a public operator register. ([LSLGA licensed-operator register](https://lslga.org/list-of-licenced-operators-by-lagos-state-lotteries-and-gaming-authority/))

### Inferences

**Corporate/KYC pack**

- CAC certificate and current company profile; RC number; registered/business addresses; constitutional documents if requested.
- Nigerian TIN, current tax-clearance evidence if available, VAT/tax status reviewed by a Nigerian accountant, company bank-account proof and beneficial-owner/director list with IDs and proof of authority for the signatory.
- Ownership/cap table, sanctions/PEP declarations, anti-bribery and conflicts policies, source-of-funds explanation if requested, and a single compliance contact.
- Domain/app ownership, production URLs, support details, product screenshots, pricing/subscription description, audience/traffic geography, acquisition channels and forecast referral volumes.

**Product and responsible-use pack**

- One-page statement that BankerAI is informational only: no bets, stakes, funds, bookmaker accounts/credentials, placement, settlement or guaranteed outcomes.
- Demo showing the pre-kickoff published prediction ledger and plain grading; no unsubstantiated win-rate/ROI claims; no implication that gambling is income or debt relief.
- 18+ audience policy; no child-directed design or marketing; approved 18+/“Bet responsibly” treatment; prominent BetKing responsible-gambling link on every BetKing call-to-action; self-exclusion/help signposting; no celebratory or loss-chasing prompts.
- Channel matrix for web/PWA/email/push/social. Mark email/SMS/native/direct campaigns as disabled until BetKing gives written approval. Include geotargeting and feature kill-switch evidence.

**Privacy/security pack**

- Current privacy notice, cookie/consent controls, data inventory and purpose/lawful-basis map; controller/processor analysis; data-subject request process; retention/deletion schedule; incident and breach-response plan; subprocessor list; cross-border transfer assessment; NDPC registration/audit evidence if applicable.
- Data-flow diagram proving server-to-server key custody and showing that BankerAI receives no BetKing password, wallet, stake or player-account token. Minimise referral data and avoid raw IP retention.
- Security questionnaire evidence: access control/MFA, secret manager and rotation, encryption in transit/at rest, dependency and vulnerability management, audit logs, rate limits, abuse monitoring, backups/restore tests, incident contacts and independent test/review evidence appropriate to the risk.

**Integration acceptance pack**

- Mapping tests for stable event/market/outcome IDs and line/specifiers; timestamp/freshness checks; repricing/suspension/void/cancelled-event handling; partial-slip rejection; idempotency; expiry; maximum-leg and quota behaviour.
- Reconciliation evidence linking every generated code request to the already-published BankerAI ledger row, the exact mapping/version shown, BetKing request ID, response, expiry and final user-facing disclosure—without logging credentials or treating the accumulator pool as published hit-rate history.
- Final approved screenshots/copy, brand assets, affiliate parameters, support runbook, incident/kill-switch drill and named owners on both sides.

**Questions requiring Nigerian legal/accounting advice**

- Whether BankerAI's tips, BetKing CTAs, affiliate remuneration and generated booking codes constitute regulated gambling advertising, facilitation or another licensed activity in each target state.
- Which gaming and advertising approvals/wording are needed, whether age/geo controls are sufficient, and whether paid predictions may be marketed alongside an operator link.
- Which entity is liable for user communications and data, which privacy roles/DPA/transfer mechanisms apply, and whether NDPC registration or annual audit filings are required for BankerAI's actual processing scale and category.
- VAT/withholding/income-tax treatment of subscription and affiliate revenue, invoices, foreign or local currency settlement, and the portal's statement that commission is tax-inclusive and the affiliate bears applicable taxes.
- Enforceability of the corrected Nigeria-specific insertion order, API/data licence, IP/brand rights, liability/indemnity, service levels, suspension/termination, audit rights and post-termination code/data handling.

### Gaps

- The regulator register is time-sensitive. BetKing's Lagos entry shown during this review ends 24 October 2026, so renewal/current territorial authority must be rechecked before launch and thereafter.
- Public documents do not decide whether BankerAI itself needs any gaming/advertising permission. That classification depends on the final commercial flow, messaging, targeting and jurisdictions.
- Public documents do not disclose BetKing's partner security questionnaire, audit requirements, minimum insurance, sandbox acceptance criteria or production-approval board.

## Recommended owner decision

Proceed with a **commercial discovery application**, not an implementation. Submit the official affiliate form, request the private read/create-unplaced-slip pilot through `affiliates@betking.com`, and require a BetKing/KingMakers product owner to confirm the Betagy or other B2B path. BankerAI should keep its bookmaker-neutral copy/share flow as the production baseline until all four conditions are met: corrected Nigeria contracts, explicit data/brand/API rights, sandbox acceptance, and current territorial/compliance approval.

