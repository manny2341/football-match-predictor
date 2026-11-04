# SportyBet Nigeria partnership and private betslip API — research notes

**Research date:** 28 September 2026  
**Scope:** Official SportyBet/Sporty Group pages and official Lagos State regulator sources. Public consumer functionality is treated as product evidence, not as API permission.

## What is the practical decision for BankerAI?

### Takeaway

BankerAI should pursue SportyBet, but as a **contract-first private integration**, not as an implementation against the consumer site. SportyBet publicly supports an unstaked booking/share-code journey and has a Nigeria partner application, yet no public external code-generation API, developer documentation or sandbox was identified. The owner should submit the partner application and simultaneously ask Nigeria support to route a written B2B/API proposal to SportyBet's commercial and product teams. Engineering may prepare mocks and an adapter boundary, but it must not call, inspect or automate consumer endpoints.

### Cited Findings

- SportyBet's Code Hub tells a customer to make selections and use **Book bet**, warns that odds or availability can change, and loads a booking code through a consumer UI. [SportyBet Code Hub](https://www.sportybet.com/int/m/code-hub/load-code?source=home)
- An official Nigeria `shareCode` page describes the result as a betslip reservation and says it is not a valid bet until the customer places it online or authorises it in a shop. [SportyBet Nigeria share-code example](https://www.sportybet.com/ng/?c=ng&shareCode=PCHZL1)
- SportyBet has a Nigeria **Partner** portal with Partner Login, Cashier Login, Terms and Conditions, and an Application Form. The publicly accessible/indexed page does not describe an affiliate API, developer programme or technical integration. [SportyBet Nigeria partner portal](https://www.sportybet.com/ng/partner/index.html)
- SportyBet's Nigeria terms limit sports data, fixtures and odds to personal use, prohibit commercial exploitation, prohibit unauthorised access/reverse engineering and allow automated or robotic traffic to be blocked. They require express prior written consent before site content is reproduced, stored, transmitted, distributed or included in another retrieval service. [SportyBet Nigeria terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)

### Inferences

- “Private API possible” is a negotiation hypothesis, not a confirmed SportyBet capability. BankerAI should ask SportyBet to confirm whether it can expose a supported interface or an approved managed workflow.
- The correct first milestone is a named SportyBet commercial/product owner and written confirmation that BankerAI's paid prediction-information service is an acceptable partner type.
- A generic affiliate or retail-agent approval would not authorise selection-level automation unless its signed terms expressly grant that right.

### Gaps

- No public SportyBet developer portal, OpenAPI/SDK documentation, sandbox, API authentication scheme, rate limits, selection-to-code endpoint or API SLA was found on the official SportyBet or Sporty Group pages reviewed.
- No public evidence establishes that SportyBet offers this interface privately, that it accepts paid prediction services as affiliates, or that its Nigeria partner portal is intended for online affiliates rather than retail agents.

## Which official channels should the owner use?

### Takeaway

Use the **Nigeria partner application** and **Nigeria support email** together. Support is the only verified public Nigeria email suitable for routing a commercial request. Phone is the next escalation path. Twitter and Telegram are routing-only channels and should not receive contracts, company records or credentials. The privacy/DPO address is for privacy and data-protection matters, not the initial sales pitch.

### Cited Findings

- Official Nigeria contact details are `nigeria.support@sportybet.com` and telephone numbers `07008888888` and `09088999988`. The complaints page also lists `@SportyBetNG` on Twitter and the official Telegram bot. [SportyBet Nigeria contact/complaints](https://www.sportybet.com/ng/m/help/about/terms-and-conditions/complaints-disputes-governing-law-and-jurisdiction)
- The official privacy policy identifies `compliance@sportybet.com` as the Data Protection Officer contact and directs ordinary customer-service matters to the support page. It also says SportyBet processes personal data under the Nigeria Data Protection Act 2023. [SportyBet Nigeria privacy policy](https://www.sportybet.com/ng/help?nav=privacy-policy)
- The official Nigeria partner portal is the only public Nigeria application route found. [SportyBet Nigeria partner portal](https://www.sportybet.com/ng/partner/index.html)
- The Kenya partner portal publishes `partners@sportybet.com` and a form asking for contact information and a social-media/marketing plan, but the page is expressly the Kenya programme. [SportyBet Kenya partner portal](https://www.sportybet.com/ke/partner/index.html)
- Sporty Group's official corporate site describes SportyBet as part of Sporty Interactive and highlights sponsorships and technology, but the public page reviewed did not expose a Nigeria business-development, media, legal or API contact. [Sporty Group](https://sportygroup.com/)

### Inferences

- Recommended initial email subject: **“Commercial/B2B partnership request — Nigeria unstaked share-code API for BankerAI.”** Ask support to assign a ticket and route it to **Nigeria Commercial Partnerships/Affiliates, Product API/Technology, and Legal/Compliance**.
- Refer to `partners@sportybet.com` only as an address published by SportyBet's Kenya portal. Do not assume it handles Nigeria; ask Nigeria support to confirm the appropriate group contact before sending confidential material.
- Use `compliance@sportybet.com` after a commercial owner is assigned, and only for a data-processing agreement, DPIA, privacy review or approved compliance escalation.
- If social channels are used, send only: company name, existing support ticket, a one-sentence request, and a request for the correct business contact. Never send incorporation documents, credentials, personal data or API secrets there.

### Gaps

- No official Nigeria-specific affiliate, business-development, sponsorship, media, legal or technology email was publicly verified.
- SportyBet does not publish a response-time commitment or commercial escalation policy for partner applications.

## Is there a Nigerian affiliate programme, and what does its public application require?

### Takeaway

A Nigeria **Partner** portal is verified; a distinct, documented Nigeria **online affiliate programme** is not. Its public/indexed page exposes an application form and separate Partner/Cashier logins but does not publish programme scope, eligibility, commission, traffic requirements, review criteria or technical entitlements. BankerAI should not describe itself as a SportyBet affiliate until SportyBet confirms the programme type and signs the relevant agreement.

### Cited Findings

- The Nigeria portal labels itself “Partner,” exposes Partner Login and Cashier Login, links Terms and Conditions, and presents an Application Form. [SportyBet Nigeria partner portal](https://www.sportybet.com/ng/partner/index.html)
- SportyBet separately offers a consumer “Refer Friends” flow that shares a referral code for gifts. That consumer promotion does not document a commercial affiliate relationship or selection-to-betslip API. [SportyBet Nigeria referrals](https://www.sportybet.com/ng/promotion/referrals/my_referrals/)
- The Kenya partner application visibly requests email, password, another contact method, referral code, and social-media links/marketing plan, and requires the applicant to confirm age and truthfulness. Those are Kenya-page requirements, not verified Nigeria requirements. [SportyBet Kenya partner portal](https://www.sportybet.com/ke/partner/index.html)
- SportyBet's consumer terms say they do not create a partnership, joint venture or principal-agent relationship unless expressly provided otherwise. [SportyBet Nigeria terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)

### Inferences

- The Cashier Login makes a retail/agent interpretation plausible, but it does not prove the portal excludes digital affiliates or B2B partners. The owner should ask this explicitly before relying on the application.
- In the application, BankerAI should describe itself precisely: a paid information/prediction service, no bets, stakes, balances, bookmaker credentials, settlement or custody; proposed users are adults in Nigeria who independently review and act on an unstaked handoff at SportyBet.
- Ask SportyBet to classify the proposal as one or more of: affiliate acquisition, approved publisher, B2B technical integration, or retail partner. The signed agreement must identify which rights attach to each classification.

### Gaps

- The Nigeria form's full fields and its partner terms were not exposed in the public page index used for this research; they may be rendered only in the interactive portal.
- No public Nigeria commission model, insertion order, prohibited-content policy, minimum traffic threshold, approval time or API entitlement was verified.

## What written permission and contract rights must BankerAI obtain?

### Takeaway

BankerAI needs a signed agreement or explicit written licence that overrides the consumer-only restrictions for the named integration. A support email that merely acknowledges the idea, a consumer account, an affiliate tracking link or access to Code Hub is not enough. The agreement must authorise **commercial, automated, server-to-server creation of unstaked reservations** and the minimum data/brand use needed to display and audit them.

### Cited Findings

- SportyBet says fixtures, sporting data, odds and betting figures are for personal use and prohibits their distribution or commercial exploitation. [SportyBet Nigeria terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- The same terms prohibit bypassing security, interfering through robots or similar devices, unauthorised access, reverse engineering, source discovery and derivative works; SportyBet may block apparent automated traffic. [SportyBet Nigeria terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- SportyBet claims intellectual-property rights in site content and requires express prior written consent for reproduction, storage, copying, transmission, distribution or inclusion in another public or private retrieval service; it also notes that supplier feeds may carry separate terms. [SportyBet Nigeria terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- The official Code Hub warns that odds or availability may change, so a code cannot be presented as a guaranteed price or guaranteed set of selections. [SportyBet Code Hub](https://www.sportybet.com/int/m/code-hub/load-code?source=home)

### Inferences

The written permission should expressly cover:

- BankerAI's company, domains, mobile/web surfaces and Nigeria territory; the paid prediction-service model; and adult-only acquisition/affiliate activity.
- Contract-authorised endpoints and credentials rather than consumer pages, undocumented calls, shared customer accounts or browser automation.
- Automated read access to the permitted SportyBet catalogue and automated creation of **unstaked** reservations/share links; no login, account access, stake, funding, bet placement, settlement or customer credentials.
- Display, short-lived caching and audit storage for fixture names, kickoff, market, selection, line, current odds, SportyBet identifiers, code/link, expiry and status; derived prediction use; exact retention and deletion rules.
- SportyBet logo/trademark, approved copy, affiliate attribution parameters, commission and reporting; no implied endorsement beyond agreed wording.
- Any sublicensed feed restrictions, privacy roles, DPA/security schedule, incident notification, audit rights, confidentiality, support, deprecation, termination and transition.
- A clause making the negotiated B2B licence govern where the consumer website terms would otherwise prohibit the authorised integration.

### Gaps

- Public sources do not identify the contracting SportyBet entity for this B2B product, the data-feed licensors whose consent may be required, or whether SportyBet may sublicense its IDs and odds to BankerAI.
- It is unknown whether SportyBet will permit retention of plaintext booking codes, derived analytics or screenshots/logos; each must be negotiated.

## What exact technical and commercial request should BankerAI send?

### Takeaway

Ask for a narrow **read/create-only, Nigeria-only, unstaked betslip reservation API**. The endpoint should accept SportyBet's own canonical selection identifiers and return an official share code or allowlisted SportyBet URL. The user must still complete age/KYC/geolocation, current-price review, stake entry and bet submission on SportyBet.

### Cited Findings

- SportyBet's consumer flow distinguishes a reservation from a placed bet: the share-code page says the bet becomes valid only after online placement or shop authorisation. [SportyBet Nigeria share-code example](https://www.sportybet.com/ng/?c=ng&shareCode=PCHZL1)
- SportyBet says Nigeria users must be Nigerian residents and within Nigeria when using its platform, and it reserves access restrictions by jurisdiction. [SportyBet Nigeria terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- SportyBet's Nigeria FAQ states that users must be at least 18 and that an ordinary betslip supports up to 50 selections, with a lower maximum for system bets. These consumer limits should be confirmed separately for any partner endpoint. [SportyBet Nigeria FAQ](https://www.sportybet.com/ng/m/help/how-to-play/faq/general)

### Inferences

The request should ask SportyBet to supply or confirm all of the following:

1. **Capability and scope:** creation of a Code Hub/unplaced-slate reservation or prefilled share link before stake entry; supported sports, pre-match/live status, markets, maximum legs, incompatible selections, Nigeria-only routing, web/app behavior and code expiry.
2. **Canonical mapping feed:** SportyBet event, competition, participant, market, outcome and line/specifier IDs; UTC kickoff; event/market status; stable versioning; aliases; cancellations/postponements; and a supported way to reconcile BankerAI fixture IDs.
3. **Quote contract:** decimal odds, odds/version identifier, observed-at timestamp, market-open/suspended status and expiry. BankerAI needs a refresh operation before creation and must be able to show price changes.
4. **Creation contract:** input of canonical IDs, exact line/specifier and idempotency key; output of `shareCode`, allowlisted HTTPS handoff URL, included and rejected legs, current odds/version, created-at, expiry, request ID and machine-readable error codes. Partial or substituted slips must be rejectable.
5. **Failure semantics:** fixture mismatch, changed participant/order, moved kickoff, suspended/closed market, price change, regional mismatch, duplicate/conflicting selections, incompatible multiple, max-leg violation, stale mapping, expired code, partial response, rate limit and outage.
6. **Security and environments:** sandbox/test catalogue and codes, production credentials, server-to-server authentication, key rotation, IP/domain allowlisting, webhook signing if used, least-privilege scopes, request signing, idempotency, encryption, secret-incident process and penetration-test expectations.
7. **Reliability:** quotas and burst limits, latency/availability SLO or SLA, maintenance windows, status page, named technical support/escalation, retry rules, versioning and deprecation notice.
8. **Commercial terms:** approval of BankerAI's paid picks, affiliate attribution on code/link, commission model and reconciliation, permitted traffic/copy, brand and data rights, territory/state coverage, liability, termination and audit/reporting.

Suggested one-paragraph request:

> BankerAI is a Nigeria-focused prediction-information service that takes no bets, stakes, deposits or bookmaker credentials. We seek a documented, read/create-only partner interface that maps SportyBet event/market/outcome IDs and creates an official unstaked Code Hub reservation or prefilled SportyBet share link. Users would complete all age, KYC, geolocation, price acceptance, stake entry and bet placement on SportyBet. Please route us to the Nigeria commercial owner and API/product team and advise whether a sandbox, data licence and affiliate attribution are available.

### Gaps

- SportyBet has not publicly confirmed which, if any, of these capabilities it can provide.
- Exact code expiry, live-selection support, maximum legs, odds acceptance and link-to-app behavior require written partner documentation and sandbox tests; consumer behavior is not a contractual guarantee.

## What should the owner prepare, submit and escalate?

### Takeaway

Prepare a compact due-diligence pack, obtain a regulatory classification opinion, submit through the official partner portal, then use the support ticket and phone line to reach a named commercial owner. Do not start production integration until the parties have signed scope/data/brand terms and SportyBet has supplied supported documentation and a sandbox.

### Cited Findings

- Lagos State's current operator register lists **Marawin Limited / Sportybet** for online sports betting/online casino from 5 January 2026 through 4 January 2027. [LSLGA licensed-operator register](https://lslga.org/list-of-licenced-operators-by-lagos-state-lotteries-and-gaming-authority/)
- The same official register separately contains Business-to-Business and Gaming Facilitation Permit categories; it does not list BankerAI or determine from public facts which category, if any, this feature would require. [LSLGA licensed-operator register](https://lslga.org/list-of-licenced-operators-by-lagos-state-lotteries-and-gaming-authority/)
- A July 2026 LSLGA notice says operators and B2B providers must comply with the recognised Lagos regulatory framework and homologation requirements. [LSLGA B2B public notice](https://lslga.org/official-public-notice-to-all-licensed-gaming-operators-b2b-providers-and-financial-partners/)
- LSLGA's official enquiry channel is `info@lslga.org`, telephone `+234 (0)808 052 5752`, or its web form. [LSLGA contact](https://lslga.org/contact/)

### Inferences

**Application pack:**

- CAC/company registration, registered address, directors/beneficial owners, tax details, authorised signatory and banking details only when requested through a verified secure channel.
- One-page product description, live URL/screenshots, target Nigerian states, traffic/audience profile and marketing plan; disclose paid subscriptions and all affiliate placements.
- Explicit boundary statement: information service only; no bets, stakes, funds, payout projections, settlement, bookmaker credentials, automated login or circumvention of SportyBet age/geolocation/KYC.
- Architecture/sequence diagram showing BankerAI pick ID → server-side mapping → SportyBet partner API → official unstaked link/code → user review on SportyBet; include data flows, subprocessors, hosting regions and retention.
- Security pack: access control, encryption, secret rotation, logging/redaction, incident response, vulnerability management, business continuity, contact list and evidence of relevant testing.
- Compliance pack: NDPA privacy notice, lawful-basis and retention assessment, draft DPA/DPIA if personal data will flow, 18+/responsible-use copy, opt-out/self-exclusion handling, affiliate disclosure, content/advertising review and Nigerian/state gaming counsel memo.
- Pilot proposal with a small market allowlist, no live betting initially, shadow testing, manual reconciliation, kill switch and measurable acceptance criteria.

**Application and escalation sequence:**

1. Ask Nigerian gaming counsel to classify the proposed information/affiliate/reservation flow state by state. For Lagos, submit a concise regulatory enquiry to LSLGA rather than assuming SportyBet's licence covers BankerAI as a B2B or facilitation provider.
2. Complete the official Nigeria partner application and retain a dated screenshot/reference. Describe the integration honestly; do not select a retail/agent category merely to gain access.
3. On the same day, email `nigeria.support@sportybet.com` with the suggested subject and paragraph above, attach only the non-confidential one-pager, include the portal application date/reference, and request a ticket number plus routing to the Nigeria commercial/affiliate and API/product owners.
4. If there is no substantive response within five business days, call `07008888888` or `09088999988` with the ticket/application reference and request the named team/contact. Repeat once after a further five business days.
5. Use `@SportyBetNG` or the official Telegram bot only to ask for ticket routing. Ask Nigeria support whether the group `partners@sportybet.com` address published on the Kenya portal is authorised for this Nigeria request before copying it.
6. Once a commercial owner responds, request an NDA if needed, capability call, written product classification, draft commercial terms, API/security questionnaire, data/brand licence and sandbox. Bring in `compliance@sportybet.com` only for the privacy/DPA workstream.
7. If SportyBet cannot provide a supported interface, ask for an approved generic affiliate/deep-link fallback. Label it “Open SportyBet”; do not claim it contains the selected picks or generates a valid code.

### Gaps

- Public sources do not reveal SportyBet's internal commercial owner, review cadence, contracting entity, security questionnaire, NDA process or expected documents.
- Regulatory classification is fact-specific. The LSLGA register and notice justify an enquiry; they do not prove BankerAI needs a B2B or gaming-facilitation permit.

## What are the non-negotiable approval and launch gates?

### Takeaway

Launch only after legal/commercial permission and technical proof converge. A working consumer code, a successful affiliate application, or a sandbox response alone is insufficient.

### Cited Findings

- SportyBet's official pages reserve age-18+ participation and warn that betting is addictive; its terms additionally impose Nigerian residence and in-country use requirements. [SportyBet Nigeria](https://www.sportybet.com/ng/?c=ng); [SportyBet Nigeria terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- Code Hub warns that odds or availability may change, and the official share-code page states that a reservation is not a placed bet. [SportyBet Code Hub](https://www.sportybet.com/int/m/code-hub/load-code?source=home); [SportyBet Nigeria share-code example](https://www.sportybet.com/ng/?c=ng&shareCode=PCHZL1)
- SportyBet's privacy policy names the NDPA 2023, purpose-specific customer-service and DPO channels, and data-subject rights. [SportyBet Nigeria privacy policy](https://www.sportybet.com/ng/help?nav=privacy-policy)

### Inferences

Required gates before production enablement:

- Signed Nigeria/state-specific agreement authorising the paid prediction service, automated unstaked reservation creation, affiliate attribution, approved wording, data caching/retention and SportyBet branding.
- Written regulatory/counsel position for each enabled state; current SportyBet licence rechecked immediately before launch; any required BankerAI registration/permit completed.
- Official API documentation, sandbox and production credentials; no use of consumer endpoints or accounts.
- Data protection/security sign-off, DPA where needed, no raw IP logging, server-side secrets, domain allowlist, audit logging and per-operator kill switch.
- Shadow test and manual review across every enabled market: 100% requested-versus-returned leg agreement, zero silent substitutions, zero ambiguous mappings, zero post-kickoff creation, and correct handling of stale odds, suspension, mismatch, duplicate/conflict, partial response, expiry, region and outage.
- User experience keeps stake entry and bet submission on SportyBet, never collects SportyBet credentials, never promises odds, clearly labels affiliate compensation, provides 18+/responsible-use messaging and degrades to BankerAI's neutral copy/share summary when the adapter is unavailable.
- Append-only, privacy-minimised audit linking the BankerAI ledger pick IDs to mapping/odds revisions, request ID, included/rejected hashes, code hash and expiry. The accumulator pool remains outside BankerAI's published hit-rate denominator.

### Gaps

- SportyBet's acceptable pilot size, SLA, incident reporting window, attribution rules and approval criteria are private negotiation items.
- The minimum regulatory testing/homologation obligations for this exact information-to-reservation flow require direct confirmation from counsel, LSLGA and SportyBet.
