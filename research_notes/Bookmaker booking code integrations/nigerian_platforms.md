# Nigerian bookmaker booking-code integrations (checked 28 September 2026)

## Which platforms officially support consumer booking codes, shared betslips, or betslip links?

### Takeaway
Consumer sharing is common, but it is not the same as a documented integration interface. Bet9ja, BetKing, SportyBet, MSport, Betway Nigeria, 1xBet Nigeria, Betano Nigeria and betPawa all document some form of customer code or share workflow; only some create a code before a wager is placed.

### Cited Findings
- **Bet9ja — confirmed pre-payment consumer code.** Bet9ja tells a logged-out customer to select outcomes, click “Book a Bet,” copy the booking number and later load or present it; its app description says the unique code can be shared with friends. The live sportsbook also accepts an operator-issued code through the official `bookABetCode` query parameter. This proves a consumer code and load link, not an external code-generation API. — [Bet9ja help](https://help.bet9ja.com/how-to-book-a-bet/); [Bet9ja app guide](https://blog.bet9ja.com/nigeria/betting-explainer-how-to-use-the-world-class-bet9ja-app/); [official example link](https://sports.bet9ja.com/?bookABetCode=5FQVB69)
- **BetKing — confirmed pre-payment consumer code.** BetKing instructs a logged-out user to select markets and click “Book,” which returns an alphanumeric booking code to use later; its current Code Zone publishes popular codes that a user can add and edit. An official `/book-bet/{code}` consumer route is also indexed. — [BetKing booking guide](https://www.betking.com/help/general-help/account-tutorials/how-to-book-a-bet/); [Code Zone](https://m.betking.com/l/code-zone/); [official example route](https://m.betking.com/book-bet/M21APR)
- **SportyBet — confirmed consumer booking/share code and prefilled share URL.** SportyBet's Code Hub says a user makes selections and clicks “Book bet,” while an official Nigeria URL using `?c=ng&shareCode=...` loads the corresponding selections. — [SportyBet Code Hub](https://www.sportybet.com/int/m/code-hub/load-code?source=home); [official Nigeria share-code example](https://www.sportybet.com/ng/?c=ng&shareCode=PCHZL1)
- **MSport — confirmed consumer share link.** MSport's official support article tells a customer to select games, use the share icon and send a link that takes the recipient to MSport to stake the games. MSport also states that Nigeria- and Ghana-generated booking codes work in both countries. — [MSport sharing guide](https://msportsupport.zendesk.com/hc/en-us/articles/22837895474839-HOW-TO-SHARE-BOOKING-CODES-VIA-SOCIAL-MEDIA); [region availability](https://msportsupport.zendesk.com/hc/en-us/articles/1500011685862-BOOKING-CODE-REGION-AVAILABILITY)
- **Betway Nigeria — confirmed current Nigeria service and consumer code.** The Nigeria site was live when checked and lists its Affiliate Program. Its FAQ explains how to load a region-specific booking code; its Bet Influencer program requires an active account and begins by placing a wager, then returns a code that can be shared in the same region. — [Betway Nigeria](https://www.betway.com.ng/); [FAQ](https://beta.betway.com.ng/frequently-asked-questions); [Bet Influencer](https://www.betway.com.ng/blog/april-2025/become-a-bet-influencer-with-betway)
- **1xBet Nigeria — confirmed logged-in save/load code.** The official Nigeria guide says an account holder selects outcomes, chooses “Save Bet Slip,” generates a code, and may copy or share it; recipients load the code and review the selections before placing their own bet. — [1xBet Nigeria guide](https://1xbet.ng/en/blog/hot-to-input-code)
- **Betano Nigeria — confirmed code, but only after a wager in the published initial flow.** Its help centre says the Nigerian “Book Code” feature initially generates a code from an already placed bet in “MyBets”; the recipient can load the code, choose their own amount and place a bet. — [Betano Nigeria help](https://support.betano.ng/hc/en-gb/articles/31624131556509-Generate-and-Load-Booking-Codes-for-Placed-Bets)
- **betPawa Nigeria — confirmed consumer code and share link.** Its official promotion explains that a placed bet can generate a booking code and social link; another customer may click the link or load the code. The cited promotion is historic, so it establishes the feature's existence, not that the promotion remains active. — [betPawa Nigeria](https://www.betpawa.ng/bet-share-bonus)
- **NairaBET — no current official booking/share documentation located.** Its current rules acknowledge that third-party and affiliate sites may display its offers or odds, but do not describe a booking-code or betslip-link feature. — [NairaBET betting rules](https://nairabet.com/bettingrules)
- **Merrybet — unverified.** No accessible current official Merrybet developer, help, affiliate or booking-code page was located. Search results dominated by lookalike/third-party domains, which were intentionally excluded.

### Inferences
- A BookerAI integration that merely detects the presence of a consumer “Book” button would be unsafe: only the operator can reliably map its changing event, market and selection identifiers and issue a native code.
- For a code-first MVP, Bet9ja, BetKing and SportyBet are functionally better fits than Betano, Betway's Influencer flow or betPawa because their published consumer flow can create a code before money is staked.
- MSport's documented share link is a good UX fit, but its public documentation still does not explain how a third party can create that link from external selection identifiers.

### Gaps
- The expiry period, maximum selections, live-bet eligibility and stability guarantees for codes were not consistently documented across operators.
- Merrybet's current official operating domain, booking-code support and Nigerian commercial contact could not be verified from an official source.
- NairaBET's current user interface may contain a booking feature, but no official page documented it and it was therefore not treated as supported.

## Does any Nigerian-facing bookmaker publish an API or partner method to create a code from event and market IDs?

### Takeaway
No investigated Nigerian-facing operator publishes a documented external API for `event ID + market ID + outcome ID -> booking code/betslip link`. Public pages describe consumer UI and affiliate tracking, not machine-to-machine betslip construction.

### Cited Findings
- SportyBet's terms say website information such as fixtures, odds and betting figures is for personal use only; commercial exploitation is prohibited, automated/robotic traffic may be blocked, and reuse of site material requires express written consent. — [SportyBet terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- NairaBET's current terms restrict site content, software and data to personal non-commercial use and expressly prohibit bots or automated betting systems. — [NairaBET terms](https://nairabet.com/terms-and-conditions)
- Bet9ja's affiliate agreement offers approved affiliates “data, images, text, link formats, widgets” and tagged links, but requires use exactly under the agreement and forbids alteration of the supplied links; it does not publish an event/market/selection API. — [Bet9ja affiliate terms](https://affiliates.bet9ja.com/terms-conditions/)
- BetKing's public affiliate material offers marketing assets and tracking-based commissions; its public booking guide creates codes through the consumer website. Neither page describes server credentials or a code-creation endpoint. — [BetKing affiliate page](https://www.betking.com/l/affiliates/); [booking guide](https://www.betking.com/help/general-help/account-tutorials/how-to-book-a-bet/)
- Betano's approved affiliates receive promotional tools and tracking links after review; its separate Book Code article documents only the consumer UI. — [Betano affiliate guide](https://support.betano.ng/hc/en-gb/articles/31555202761373-Becoming-a-Betano-Affiliate-Start-Promoting-and-Earning-Commissions); [Book Code](https://support.betano.ng/hc/en-gb/articles/31624131556509-Generate-and-Load-Booking-Codes-for-Placed-Bets)
- 1xBet's public partner terms define a referral link carrying an affiliate identifier, while its Nigeria booking-code guide requires a player account and the consumer “Save Bet Slip” flow. — [1xPartners terms](https://1xpartners.com/ru/terms); [1xBet Nigeria guide](https://1xbet.ng/en/blog/hot-to-input-code)
- As a contrast, operators that intentionally expose betslip deep-linking publish a formal schema with fixture, market and option IDs and optional tracking parameters. The investigated Nigerian operators publish no equivalent documentation. — [official Ladbrokes Sports API deep-link schema](https://sportsapi.betstation.ladbrokes.com/restapi/elementsdeeplink.html)

### Inferences
- “No public API” does not prove that private integrations do not exist. It means BankerAI must obtain a written commercial agreement, documentation and credentials before automating code creation.
- Calling undocumented browser endpoints, scripting consumer accounts, reverse-engineering code formats or copying internal IDs would conflict with the stated product boundary and, for SportyBet and NairaBET, with explicit published restrictions.
- A data-feed vendor's generic bookmaker URL is not sufficient evidence that the Nigerian operator authorised betslip prepopulation; operator approval and Nigeria-specific validation are still required.

### Gaps
- Private affiliate dashboards and B2B contracts are not publicly inspectable. Bet9ja, BetKing, SportyBet, MSport, Betway, 1xBet and Betano may offer negotiated interfaces that only become visible after approval.
- No operator published API SLAs, rate limits, webhook events, sandbox credentials or a stable mapping contract for Nigerian event/market IDs.

## Which official affiliate or deep-link routes are available, and at what access level?

### Takeaway
Formal affiliate programs exist, but their public offer is acquisition tracking rather than betslip construction. Betano, Bet9ja and BetKing provide the clearest Nigeria-specific application paths; Betway and 1xBet have global programs; SportyBet and MSport need direct clarification.

### Cited Findings
- **Bet9ja — affiliate approval required.** Applicants are manually reviewed, receive an Affiliate ID and operator-formatted tagged links, and must identify their site; a sub-affiliate requires advance notification and approval. The public contact is `affiliates@bet9ja.com`/`affiliatesupport@bet9ja.com` through the affiliate site. — [how it works](https://affiliates.bet9ja.com/how-it-works/); [terms](https://affiliates.bet9ja.com/terms-conditions/)
- **BetKing — affiliate approval required.** The official Nigeria page links to an application hosted by KingMakers and advertises marketing material plus commission; its terms limit “New Customers” to residents of Nigeria and attribute them through the affiliate tracking link. — [application page](https://www.betking.com/l/affiliates/); [affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/)
- **Betano Nigeria — affiliate approval required, with explicit local contact.** The help centre says applications are reviewed before tools and tracking links are issued; it lists `affiliates.nigeria@kaizengaming.com` for the program and `marketing.nigeria@kaizengaming.com` for commercial inquiries. The registration form includes “Betano NG” as a selectable brand. — [affiliate guide](https://support.betano.ng/hc/en-gb/articles/31555202761373-Becoming-a-Betano-Affiliate-Start-Promoting-and-Earning-Commissions); [contact](https://support.betano.ng/hc/en-gb/articles/31555121069853-Marketing-Advertising-Sponsorship-and-Affiliate-Program-Inquiries); [application](https://affiliates.betano.com/registration.asp)
- **Betway — affiliate program plus account-level influencer program.** Betway.Partners accepts applications for customised affiliate arrangements, while the Nigeria consumer Influencer program shares a code only after an eligible account holder places a five-leg wager and limits the code to its originating region. — [Betway.Partners](https://www.betway.partners/); [Betway Nigeria Influencer](https://www.betway.com.ng/blog/april-2025/become-a-bet-influencer-with-betway)
- **1xBet — affiliate tracking only in public terms.** 1xPartners defines a referral URL containing the partner's identifier and requires promotional material to comply with the law where shown. It does not describe selection-level deep links. — [1xPartners terms](https://1xpartners.com/ru/terms)
- **SportyBet — partner portal exists, scope unclear.** The Nigeria portal offers an application form, but the public page does not state whether it is a retail-agent, affiliate or technical-integration program. SportyBet lists `nigeria.support@sportybet.com`; its Kenya version publicly lists `partners@sportybet.com`, but that address was not confirmed as Nigeria-specific. — [Nigeria partner portal](https://www.sportybet.com/ng/partner/index.html); [Nigeria contact](https://www.sportybet.com/ng/help?nav=privacy-policy); [Kenya partner portal](https://www.sportybet.com/ke/partner/index.html)
- **MSport — no public affiliate application found.** The current Nigeria footer lists `marketing.nigeria@msport.com` for “Business and Others,” which is the official contact path for a private integration inquiry. — [MSport Nigeria](https://www.msport.com/)
- **NairaBET — affiliate activity exists, but current public terms are sparse.** NairaBET's official LinkedIn page advertised an offline affiliate program, unique links and `affiliate@nairabet.com`; the current official site lists `supports@nairabet.com`. — [official NairaBET LinkedIn post](https://www.linkedin.com/posts/nairabet_affiliatemarketing-remotejobs-extraincome-activity-7123256244575817728-Ba8H); [NairaBET contact](https://nairabet.com/contact-us)
- **betPawa — consumer sharing documented, public technical/affiliate application not located.** Its official booking-code promotion shows a share link and Nigeria-only bonus attribution but no external builder or developer registration. — [betPawa Nigeria](https://www.betpawa.ng/bet-share-bonus)

### Inferences
- Bet9ja's tagged links, BetKing's tracking links and Betano's affiliate links should be treated as landing/acquisition links unless an affiliate manager provides written documentation that they may carry betslip selections.
- The most credible outreach sequence is Bet9ja and BetKing first for pre-payment code creation, SportyBet/MSport in parallel for share-link access, and Betano as a highly responsive commercial fallback whose consumer code flow otherwise does not fit BankerAI's boundary.

### Gaps
- Betway.Partners does not publicly enumerate whether Nigeria is available in the application or whether an approved affiliate can create selection-level deep links.
- The exact nature of SportyBet Nigeria's “Partner” program and whether `partners@sportybet.com` serves Nigeria require confirmation.
- Current Merrybet affiliate/application details could not be verified from an official source.

## What approvals, credentials, geography and terms matter for BankerAI?

### Takeaway
BankerAI needs operator-by-operator written approval covering its prediction product, Nigeria, selection-level linking, branding, responsible-gambling presentation and data use. Affiliate approval alone is insufficient unless the contract explicitly authorises betslip construction.

### Cited Findings
- Bet9ja manually approves sites, may reject or terminate unsuitable sites, requires compliance with applicable laws and supplied materials, and prohibits affiliates from implying sponsorship or endorsement. — [Bet9ja affiliate terms](https://affiliates.bet9ja.com/terms-conditions/)
- BetKing's affiliate agreement attributes only new Nigeria-resident customers through its tracking link and makes the commercial model subject to an insertion order. — [BetKing affiliate terms](https://www.betking.com/help/general-help/affiliate-terms-conditions/)
- Betano issues tools and tracking links only after application review and directs Nigeria-specific commercial questions to its local affiliate and marketing emails. — [Betano affiliate guide](https://support.betano.ng/hc/en-gb/articles/31555202761373-Becoming-a-Betano-Affiliate-Start-Promoting-and-Earning-Commissions); [Betano contact](https://support.betano.ng/hc/en-gb/articles/31555121069853-Marketing-Advertising-Sponsorship-and-Affiliate-Program-Inquiries)
- SportyBet expressly prohibits commercial exploitation of fixtures, odds and betting figures and blocks automated activity unless consent is obtained; it also says third-party links are not endorsements. — [SportyBet terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- Betway's consumer codes are region-specific; MSport says Nigeria/Ghana codes can cross those two regions; Betway's Influencer code is also restricted to its originating region. — [Betway FAQ](https://beta.betway.com.ng/frequently-asked-questions); [MSport region support](https://msportsupport.zendesk.com/hc/en-us/articles/1500011685862-BOOKING-CODE-REGION-AVAILABILITY); [Betway Influencer](https://www.betway.com.ng/blog/april-2025/become-a-bet-influencer-with-betway)
- NairaBET prohibits bots and non-commercial reuse of its site material, so any automated use needs a separate written licence even if an affiliate relationship is available. — [NairaBET terms](https://nairabet.com/terms-and-conditions)

### Inferences
- Required contract questions should include: access to the operator's canonical event/market/selection IDs; code/link creation endpoint; sandbox and production credentials; link and code expiry; odds-change behaviour; void/closed-market handling; geography; rate limits; branding; permitted copy; age and responsible-gambling controls; affiliate attribution; audit logs; support/escalation; deprecation notice; and termination behaviour.
- BankerAI should never send a stake, execute a bet, authenticate to a customer's bookmaker account or store bookmaker credentials. The safest handoff ends with a bookmaker-hosted betslip that the user reviews, edits and submits.
- Because BankerAI sells prediction access, operators may assess it as gambling-adjacent marketing even though it does not accept bets. Product screenshots, responsible-gambling wording, age-gating approach and a plain “we do not take bets” description should accompany applications.

### Gaps
- Operator-specific advertising-review requirements, minimum traffic, commission schedules and technical-security questionnaires are mostly private.
- No public source confirmed whether an operator would approve a paid prediction subscription service as an affiliate; this must be disclosed and approved in writing.

## What architecture and provider combination should BankerAI choose?

### Takeaway
Build a contract-gated server-side adapter, not a scraper. Pursue Bet9ja and BetKing as the first code-generation partners, with SportyBet or MSport as the conversion-oriented second integration; keep Betano as a well-documented affiliate fallback and do not launch automated codes for any operator until its private API or approved workflow is supplied.

### Cited Findings
- Bet9ja combines a pre-payment Book-a-Bet flow, an official load URL and a mature manually approved affiliate program. — [booking guide](https://help.bet9ja.com/how-to-book-a-bet/); [official example](https://sports.bet9ja.com/?bookABetCode=5FQVB69); [affiliate program](https://affiliates.bet9ja.com/how-it-works/)
- BetKing combines pre-payment code creation, an official code-load route and a Nigeria-specific affiliate application. — [booking guide](https://www.betking.com/help/general-help/account-tutorials/how-to-book-a-bet/); [official route](https://m.betking.com/book-bet/M21APR); [affiliate program](https://www.betking.com/l/affiliates/)
- SportyBet and MSport have the most directly documented share-link experiences, but neither publishes an external creation API; SportyBet's current terms additionally require written consent for commercial or automated use. — [SportyBet example](https://www.sportybet.com/ng/?c=ng&shareCode=PCHZL1); [MSport sharing](https://msportsupport.zendesk.com/hc/en-us/articles/22837895474839-HOW-TO-SHARE-BOOKING-CODES-VIA-SOCIAL-MEDIA); [SportyBet terms](https://www.sportybet.com/ng/help?nav=terms-and-conditions&subNav=anti-money-laundering)
- Betano provides a current Nigeria-specific affiliate application and named commercial contacts, but its published Book Code flow requires a wager first. — [affiliate application](https://affiliates.betano.com/registration.asp); [Nigeria contact](https://support.betano.ng/hc/en-gb/articles/31555121069853-Marketing-Advertising-Sponsorship-and-Affiliate-Program-Inquiries); [Book Code flow](https://support.betano.ng/hc/en-gb/articles/31624131556509-Generate-and-Load-Booking-Codes-for-Placed-Bets)

### Inferences
- **Primary commercial route:** request a private, read/create-only betslip interface from Bet9ja and BetKing. Require the operator to issue the final code/link and current odds; BankerAI should submit only mapped selection IDs and an idempotency key.
- **Secondary route:** request the same from SportyBet or MSport, prioritising whichever supplies a documented sandbox, stable ID feed, Nigeria-authorised share links and written commercial permission.
- **Fallback launch:** show approved affiliate/event landing links only. Label them “Open at bookmaker,” never “Place bet,” and make the user rebuild/review selections on the operator site. Do not imply that a generic tracking link contains the chosen BankerAI picks.
- **Adapter boundary:** `resolveSelections()` maps BankerAI's fixture/market/outcome to an operator's canonical IDs; `createBetslip()` calls only a documented partner endpoint; `status()` distinguishes expired, odds-changed, suspended and unmapped selections; `handoffUrl()` returns only an allow-listed HTTPS operator domain. Store no stakes, login tokens or customer bookmaker credentials.
- **Safety controls:** server-side operator allow-list, signed outbound state, strict URL validation, per-operator kill switch, idempotency, short cache lifetime, pre-kickoff and market-open checks, audit log of requested IDs and provider response, and a user confirmation screen showing bookmaker, selections, live odds caveat and responsible-gambling notice.
- **Do not use:** unofficial “code converter” sites, browser automation against consumer accounts, undocumented endpoints, copied mobile-app traffic, code-algorithm reverse engineering, or a shared BankerAI bookmaker account. These approaches cannot establish operator permission and would make failures, odds changes and account ownership opaque.

### Gaps
- The recommendation must be re-ranked after operators disclose private API capabilities, commercial terms, review requirements and technical SLAs.
- Conversion, code-success rate and market-mapping coverage cannot be estimated from public documentation; run a shadow integration and then a small approved A/B rollout before broad release.
