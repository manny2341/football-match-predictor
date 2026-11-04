# Football booking-market terminology and settlement

## Are total bookings, total cards, and booking points interchangeable?

### Takeaway
No. “Total cards” and “total bookings” are often labels for a card-count market, but the operator’s rules still control how a red card and a second-yellow dismissal are counted. “Booking points” is a separate weighted-points market, commonly 10 points for a yellow and 25 for a red, and must not be converted to a card total without reading the operator’s definition.

### Cited Findings
- bet365’s **Number of Cards in Match** rule counts a yellow as 1 and a red as 2, ignores the second yellow that leads to dismissal, and therefore caps one player at 3 cards. — [bet365 Card Markets](https://help.bet365.com/s/en-at/sportsrules/soccer/card-markets) (accessed 2026-09-30)
- Paddy Power’s **Card Index / Total Cards** rule is materially different: yellow = 1, straight red = 1, and two yellows resulting in dismissal = 2; yellow followed by a straight red is also 2, not 3. — [Paddy Power Football Cards Rules/Bookings Markets](https://helpcenter.paddypower.com/app/answers/detail/a_id/10089/) (accessed 2026-09-30)
- Sky Bet likewise defines Over/Under Cards as yellow = 1, straight red = 1, and a two-yellow dismissal = 2. — [Sky Bet Football General Rules](https://support.skybet.com/app/answers/detail/football-general-rules) (accessed 2026-09-30)
- William Hill’s published Soccerstats rule defines booking points as yellow = 10, red = 25, maximum 35 points per player; its card/bookings count markets separately cap a player at two cards. — [William Hill Retail Fair Deal Rules, Soccerstats](https://help.williamhill.com/hc/en-gb/articles/29405815100829-Retail-Fair-Deal-Rules) (accessed 2026-09-30)
- BetKing’s official football rules list **Total Booking Points** (yellow = 10, red = 25, maximum 35 per player) separately from **Card Bookings Over/Under** and **Total Bookings FT**. — [BetKing Football Rules](https://www.betking.com/help/sports-help/football/football/) (accessed 2026-09-30)
- SportyBet’s official football help similarly distinguishes **Exact Bookings** (yellow = 1 booking, red = 2, second yellow leading to red ignored) from **Booking Point Range** (yellow = 10, red = 25). — [SportyBet Football Help](https://www.sportybet.com/tz/m/help/how-to-play/sports/football?locale=en) (accessed 2026-09-30; Tanzania edition, so use as terminology evidence, not as proof of Nigerian availability or terms)

### Inferences
- A BankerAI label or prediction must preserve its unit: “over 4.5 cards/bookings” is not the same claim as “over 40.5 booking points.” Even two card-count selections can settle differently after a straight red because bet365 counts it as 2 while Paddy Power and Sky Bet count it as 1. — [bet365](https://help.bet365.com/s/en-at/sportsrules/soccer/card-markets); [Paddy Power](https://helpcenter.paddypower.com/app/answers/detail/a_id/10089/); [Sky Bet](https://support.skybet.com/app/answers/detail/football-general-rules) (accessed 2026-09-30)
- “Bookings” can be used loosely in sportsbook copy to mean either a count or weighted points. Support should repeat the exact market title and threshold shown in the user’s betslip, not paraphrase it merely as “cards.” — [BetKing Football Rules](https://www.betking.com/help/sports-help/football/football/) (accessed 2026-09-30)

### Gaps
- No industry-wide standard fixes the meaning of “total bookings.” The betslip label plus the operator’s event-specific rules are the authoritative combination.

## What common settlement differences matter to users?

### Takeaway
The decisive differences are red-card weighting, treatment of a second yellow, who received the card, the time window, post-whistle and half-time cards, player participation, abandonment, and the operator’s settlement-data source. The usual match-card cutoff is 90 minutes plus stoppage time, excluding extra time, but users must check the exact market because exceptions exist.

### Cited Findings
- bet365 settles Number of Cards in Match from cards shown during the scheduled 90 minutes, ignores cards after the full-time whistle, excludes non-players such as managers and unused substitutes, and ordinarily voids an abandoned match unless settlement is already determined. — [bet365 Card Markets](https://help.bet365.com/s/en-at/sportsrules/soccer/card-markets) (accessed 2026-09-30)
- bet365 places half-time cards shown to active players into the second-half card total, illustrating that half-time treatment can be market-specific. — [bet365 Card Markets](https://help.bet365.com/s/en-at/sportsrules/soccer/card-markets) (accessed 2026-09-30)
- Paddy Power says half-time bookings count, post-final-whistle bookings do not, and cards to managers, coaches or players off the field do not count; its Player to be Booked market is normal time only. — [Paddy Power Football Cards Rules/Bookings Markets](https://helpcenter.paddypower.com/app/answers/detail/a_id/10089/) (accessed 2026-09-30)
- Sky Bet’s Over/Under Cards rules exclude extra time and cards after the final whistle, and count only cards shown to players currently on the pitch, not managers or substitutes. — [Sky Bet Football General Rules](https://support.skybet.com/app/answers/detail/football-general-rules) (accessed 2026-09-30)
- William Hill’s Soccerstats rules exclude extra time; count cards only for active players before the final whistle; include a retrospective VAR card at half-time; and exclude cards issued after the final whistle. — [William Hill Retail Fair Deal Rules, Soccerstats](https://help.williamhill.com/hc/en-gb/articles/29405815100829-Retail-Fair-Deal-Rules) (accessed 2026-09-30)
- Betfair’s default football rule is 90 minutes plus added time, excluding extra time and penalty shoot-outs unless stated otherwise; it also says Player Carded bets are void for players who never take part and that later appeals or rulings are not considered after the ruling body’s verdict used for settlement. — [Betfair Sportsbook Football/Soccer Rules](https://support.betfair.com/app/answers/detail/a_id/10555/) (accessed 2026-09-30)
- Sky Bet says it uses Opta for competitions on which it offers statistics markets, and its priority order for some football settlement is Opta, then its feed provider, then the official competition website; this can differ from public match reports. — [Sky Bet Football Rules Hub](https://support.skybet.com/app/answers/detail/football-rules-hub/) (accessed 2026-09-30)

### Inferences
- Before comparing a BankerAI card prediction with a sportsbook line, support should check: (1) card count or booking points, (2) the red/second-yellow formula, (3) whether bench/manager/half-time/post-whistle cards count, (4) normal time versus an expressly named extra-time market, and (5) the settlement provider. — [bet365](https://help.bet365.com/s/en-at/sportsrules/soccer/card-markets); [Paddy Power](https://helpcenter.paddypower.com/app/answers/detail/a_id/10089/); [Sky Bet](https://support.skybet.com/app/answers/detail/football-general-rules); [William Hill](https://help.williamhill.com/hc/en-gb/articles/29405815100829-Retail-Fair-Deal-Rules) (accessed 2026-09-30)
- A news app’s displayed card total is not necessarily settlement evidence. The operator’s named data source and written rules govern, especially for red-card sequences and later statistical corrections. — [Sky Bet Football Rules Hub](https://support.skybet.com/app/answers/detail/football-rules-hub/); [Betfair Football/Soccer Rules](https://support.betfair.com/app/answers/detail/a_id/10555/) (accessed 2026-09-30)

### Gaps
- Some operator rules do not explicitly state every edge case (for example, the exact classification of a half-time card in every full-match market). If the betslip’s event notes are silent, the user should ask that operator before placing the bet.

## What caveats should BankerAI communicate before directing a user to a bookmaker?

### Takeaway
BankerAI should not state that a bookmaker “carries National League total bookings” from a generic rules page or league landing page alone. It should distinguish support for the product type from live availability on the named fixture, in the user’s Nigerian account and location, and avoid framing any operator as a route to returns.

### Cited Findings
- On 2026-09-30, SportyBet Nigeria’s official National League list showed the day’s Eastleigh–Southend and Tamworth–Sutton fixtures, and the individual pages exposed 213 and 220 pre-match markets respectively; however, the rendered Main-market pages contained no “Card” or “Booking” market label. — [SportyBet Nigeria National League list](https://www.sportybet.com/ng/lite/events?fromUrl=/ng/lite/menu&sportId=sr:sport:1&tournamentId=sr:tournament:173&weekId=0); [Eastleigh–Southend event](https://www.sportybet.com/ng/lite/preMatch/detail?eventId=sr:match:72740666&marketGroupsName=Main&sportId=sr:sport:1); [Tamworth–Sutton event](https://www.sportybet.com/ng/lite/preMatch/detail?eventId=sr:match:72740668&marketGroupsName=Main&sportId=sr:sport:1) (accessed 2026-09-30)
- SportyBet Nigeria’s event footer states that the service is 18+ and identifies Nigerian licensing, while its generic product documentation includes booking markets; neither fact proves that a booking market is open for a particular National League fixture. — [SportyBet Nigeria event page](https://www.sportybet.com/ng/lite/preMatch/detail?eventId=sr:match:72740666&marketGroupsName=Main&sportId=sr:sport:1); [SportyBet Football Help](https://www.sportybet.com/tz/m/help/how-to-play/sports/football?locale=en) (accessed 2026-09-30; help-page jurisdiction caveat applies)
- BetKing publishes rules for Total Booking Points and card/bookings totals, proving that those market types exist in its product taxonomy, but the rules page does not establish that either is offered on an England National League fixture. — [BetKing Football Rules](https://www.betking.com/help/sports-help/football/football/) (accessed 2026-09-30)
- Paddy Power had an official English National League odds page and separately publishes football card rules, but those two pages do not establish a card market on every National League match or availability to a Nigerian customer. — [Paddy Power English National League](https://www.paddypower.com/football/english-national-league/tamworth-fc-v-scunthorpe-34500505); [Paddy Power Football Cards Rules](https://helpcenter.paddypower.com/app/answers/detail/a_id/10089/) (accessed 2026-09-30)
- bet365’s own card-betting guide says a separate cards section exists for “most big matches,” not all matches. Its help centre also says betting-market availability is at bet365’s discretion, location can prevent placement, and in-play markets may be suspended or removed. — [bet365 Card Betting Explained](https://news.bet365.com/en-gb/article/football-card-betting-explained/2025061111585124099); [bet365 Why can’t I place a bet?](https://help.bet365.com/s/en-ci/sports/bet-placement) (accessed 2026-09-30)
- GambleAware advises setting a spending limit in advance and not chasing losses because attempts to win losses back often lead to larger losses. — [GambleAware: Advice to consider if you’re gambling](https://www.gambleaware.org/advice/for-your-gambling/advice-to-consider-if-you-re-gambling/) (accessed 2026-09-30)

### Inferences
- Safe support wording: “Market menus change by operator, fixture, time, account and location. I can point you to operators whose rules describe card or booking-points products, but please confirm the exact fixture and market in your own logged-in Nigerian account; a league page or generic rules page is not proof that the line is currently available.” — [bet365 availability guidance](https://help.bet365.com/s/en-ci/sports/bet-placement); [SportyBet Nigeria National League list](https://www.sportybet.com/ng/lite/events?fromUrl=/ng/lite/menu&sportId=sr:sport:1&tournamentId=sr:tournament:173&weekId=0) (accessed 2026-09-30)
- It is defensible to say **SportyBet Nigeria and BetKing document the market type**, and that SportyBet Nigeria lists National League fixtures. It is not defensible, on the official evidence reviewed, to promise that either currently offers a total-cards/bookings or booking-points line for every National League match. — [SportyBet Nigeria](https://www.sportybet.com/ng/lite/events?fromUrl=/ng/lite/menu&sportId=sr:sport:1&tournamentId=sr:tournament:173&weekId=0); [BetKing Football Rules](https://www.betking.com/help/sports-help/football/football/) (accessed 2026-09-30)
- Any bookmaker mention should be factual and non-promotional: no “best book,” no expected-return claim, no suggestion to open multiple accounts to find action, and no instruction to chase a missing or losing market. — [GambleAware](https://www.gambleaware.org/advice/for-your-gambling/advice-to-consider-if-you-re-gambling/) (accessed 2026-09-30)

### Gaps
- Official public pages did not provide a stable, bookmaker-by-bookmaker guarantee of National League card-market coverage. Live availability can change after this access time and may differ between Nigerian and foreign editions.
- The SportyBet Nigeria Main-market render may omit a market housed in another app tab or dynamically loaded view; absence from that render should be reported as “not verified,” not “the operator never offers it.”

## How can a user verify the market in a sportsbook interface?

### Takeaway
The user should verify the exact fixture, open all market groups, match the market title and unit to BankerAI’s pick, read the displayed rules/event notes, and confirm the same wording in the betslip before placing anything. If no qualifying line is visible, support should say it is unavailable or unverified for that account at that moment rather than substitute a different market.

### Cited Findings
- bet365 says card markets are normally found in a fixture’s separate **Cards** section and may also appear in **Bet Builder**; Number of Cards is commonly presented as an over/under line such as 4.5. — [bet365 Card Betting Explained](https://news.bet365.com/en-gb/article/football-card-betting-explained/2025061111585124099) (accessed 2026-09-30)
- Sky Bet’s RequestABet guidance tells users to open the match and navigate its market sections, and says each component remains subject to its individual market rules. — [Sky Bet RequestABet General Info](https://support.skybet.com/app/answers/detail/request-a-bet-general-info) (accessed 2026-09-30)
- bet365 warns that a selection’s line, odds or availability can change between adding it to the betslip and confirmation, and says the bettor is responsible for checking the amount, sport, event and market. — [bet365 Placing a Bet FAQs](https://help.bet365.com/s/en-ci/sports/placing-a-bet) (accessed 2026-09-30)

### Inferences
- Recommended verification steps for a BankerAI support reply:
  1. Search the exact teams and kickoff, then confirm the competition says **England – National League** (not UEFA Nations League, National League North/South, a reserve match, or a similarly named team).
  2. Open **All Markets / More Markets**, then **Cards / Bookings / Discipline / Stats**; also inspect Bet Builder only if the user is asking for a Bet Builder leg.
  3. Look for the exact unit: **Total Cards/Total Bookings** (count) or **Total Booking Points** (weighted points), plus full-match versus team/half/player scope.
  4. Open the market’s “i”, rules, or event notes and check red-card weighting, second-yellow treatment, eligible recipients, 90-minutes/extra-time wording, abandonment and settlement source.
  5. Add the selection to the betslip without placing it and re-read the exact fixture, market title, threshold and current line; remove it if the wording differs from the BankerAI pick.
  6. If no matching market appears, do not substitute player-carded, red-card, booking-points or a different threshold. Ask the bookmaker’s support whether that exact market is planned, or accept that it is currently unavailable. — [bet365 Card Betting Explained](https://news.bet365.com/en-gb/article/football-card-betting-explained/2025061111585124099); [bet365 Placing a Bet FAQs](https://help.bet365.com/s/en-ci/sports/placing-a-bet); [Sky Bet RequestABet](https://support.skybet.com/app/answers/detail/request-a-bet-general-info) (accessed 2026-09-30)
- Concise support answer template: “`Total cards/bookings` and `booking points` are not interchangeable. [Operator] documents [exact market type], but availability is match-, account- and location-specific. Open [fixture] → All/More Markets → Cards/Bookings, verify the threshold and the red-card/second-yellow rule in the betslip, and note that normal card totals usually exclude extra time unless the market expressly says otherwise. If the exact line is not shown, it is not currently verified. BankerAI is informational and does not take or settle bets; set a limit and do not chase losses.” — [bet365 market availability](https://help.bet365.com/s/en-ci/sports/bet-placement); [GambleAware](https://www.gambleaware.org/advice/for-your-gambling/advice-to-consider-if-you-re-gambling/) (accessed 2026-09-30)

### Gaps
- Menu names differ by desktop/mobile/light interfaces and can change without notice. Support should describe likely paths but ask the user to use the operator’s current search and help links rather than promise an exact tab name.
