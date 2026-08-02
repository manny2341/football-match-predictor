# Display conventions

Two defect classes accounted for most of the user-visible bugs found in the
July 2026 audit. Both are easy to reintroduce and neither is caught by
TypeScript, the build, or axe — every instance shipped green. These are the
rules that would have prevented them.

---

## 1. A count and the list it labels must come from the same expression

Four separate bugs, one shape: a number measured against one set, rendered
beside a list built from another.

| Where | Counted | Displayed | Result |
|---|---|---|---|
| Accumulator | picks | slips needing distinct **fixtures** | "5 available", couldn't build 2 legs |
| Track Record | stored picks | **graded** picks | record stopped days short, looked hidden |
| Picks date chips | `rawPicks` | picks after confidence/market/league filters | "Today (5)", one pick below |
| Picks pool | filtered picks | picks after **Settings** preferences | 4 of 5 vanished silently |

**Rule.** Derive the count from the same array you render, or from the array
plus exactly the one filter the control represents:

```ts
// WRONG — counts everything, renders a filtered subset
const count = rawPicks.filter(isToday).length;
const shown = rawPicks.filter(isToday).filter(passesFilters);

// RIGHT — one base, and the chip's own filter is the only difference
const base  = rawPicks.filter(passesNonDateFilters);
const count = base.filter(isToday).length;
const shown = base.filter(isToday);
```

**Corollary.** If something filters *after* the count — personalisation,
a tier cap, a correlation rule — say so on screen. Silent removal reads as
data going missing, which is worse than the removal itself.

---

## 2. A figure must carry its sample and its source

Four components independently called `api.picks({ mode: "backtest" })` and
labelled the output **"Last 100 picks"**. The backtest re-scores historical
fixtures and says nothing about how the published product performed; "100"
was the *request size*, not a sample that existed. On the account page it
read as the customer's own accuracy.

The same shape then produced a worse bug: `picksHistory` timed out at 12s
(under Railway's 10–15s cold start), returned an **empty success**, and the
caller read that as "nothing has settled" — so the page published backtest
figures as the live record while 31 graded picks sat in the database.

**Rule.** Use `lib/useSettledMetrics.ts`. It owns source selection, sample
size, the 7-day window and the fallback. Do not re-implement it — the reason
this shipped four times is that four components each had their own copy.

```ts
const data = useSettledMetrics(100);
// data.metrics · data.recent · data.sample · data.isLive
```

Three things it enforces, all learned the hard way:

- **Live settled picks win**; the backtest is a *labelled* fallback, never a
  silent one.
- **Zero sample renders `—`, never `0%`.** A percentage over an empty sample
  is unknown, not zero — "0%" reads as the model going 0-for-something.
- **The label names its source.** `Last N settled picks` when live,
  `Backtest · N picks` when not. A tile saying "settled" above a disclaimer
  saying "backtest" is a contradiction, and the label is usually the one lying.

**Corollary.** A failed fetch and an empty result are different states. Return
a distinguishable failure (`unavailable: true`) rather than an empty success,
and match the timeout to the backend's real cold-start window.

---

## Why these aren't caught automatically

Every instance passed `tsc`, passed the build, and passed axe with zero
violations. They were only ever found by comparing a rendered number against
the database. When adding a figure or a count, check it against the source of
truth once — that is the only step that catches this class.
