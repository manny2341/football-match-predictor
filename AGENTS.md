# BankerAI — agent instructions

> **Working method:** before the first edit or command of any task, read and follow
> `.claude/skills/fable-playbook/SKILL.md` (the fable-playbook): plan before starting, break
> work into checkable steps, verify before reporting done. The rules in this file and in
> `CLAUDE.md` win where they conflict.

## Always-on product contract

BankerAI is an informational football-prediction service for the Nigerian market. It is not a
bookmaker: it takes no bets, holds no stakes and settles nothing. Its value depends on a complete,
checkable record of predictions published before kickoff and graded after the real result.

Preserve these product invariants:

1. **Publish only reconstructed performance:** hit rate, accuracy, streaks and similar claims must
   be computed from settled `picks_history` rows where `correct IS NOT NULL`. ROI is not currently
   publishable because the historical bookmaker-price coverage is insufficient. When a claim
   cannot be reconstructed, point to the live Track Record instead.
2. **Show only accountable picks:** every visible pick must have been recorded before kickoff and
   be gradable. `picks_history` is the published ledger. The accumulator pool is the deliberate
   exception and is audited separately in `served_pool_picks`; it must never enter the published
   hit-rate denominator.
3. **The server decides money and entitlement:** clients send a plan identifier, never a trusted
   amount or tier. Derive tiers from verified Supabase identity and revalidate settled payments
   before granting access.

Also preserve these cross-cutting rules:

- BankerAI reports outcomes plainly; it does not console, congratulate or disguise losses.
- Never publish subscriber counts, store or log raw IP addresses, expose secrets, or trust
  provider-returned metadata without validation.
- Never delete ledger rows. Void ungradable picks with a reason; never void an already graded pick.
- Public commitment proofs must be identity-independent, cover no more than the anonymous
  allowance, and be reproducible through a BankerAI-domain endpoint without printing an
  infrastructure-provider hostname.
- Keep each sport's performance record separate. Football remains in `picks_history`; basketball
  and tennis stay shadow-only in `sport_predictions` until their real feed, grader and settled
  validation record have passed an explicit launch review.
- Filter eligible picks first and apply tier caps last.
- A change is incomplete until every surface that renders or enforces the same fact is consistent.
- Do not change model logic, odds logic, tier names, allowances or prices as a side effect.

Push back before implementing any request that weakens a product, ledger, payment, entitlement,
privacy or security invariant.

## Context routing

This is the small always-loaded layer. `CLAUDE.md` contains the detailed BankerAI reference. Do not
read it wholesale for routine work: list headings with `rg -n "^#{1,3} " CLAUDE.md` and open only
the sections relevant to the task. This file controls if workflow wording conflicts; stricter
product, payment, security, privacy, accessibility, ledger and model-correctness rules remain
binding.

- product invariants and recurring bug classes: `CLAUDE.md` §1
- graph discovery: §2
- commands and retraining order: §3
- stack, architecture and data model: §§4–5
- pricing, payments and entitlement: §6
- Python, React, controls, security and copy: §7
- verification, deployment and git: §8
- approved international-fixture scope: §9
- prohibited approaches: §10

Read `README.md`, migrations, provider documentation and generated data only when the task touches
them. Treat plans and prose as intent, not evidence that deployed code behaves a certain way.

Begin non-trivial code discovery with a narrow `graphify query --budget 800`; cap routine queries
at `1600` and prefer `explain`, `affected` or `path` for named relationships. If Graphify is
unavailable, use narrow `rg` searches and source reads instead of blocking. The graph is a map, not
evidence: verify findings in the smallest relevant source slice. Refresh it after symbol or
dependency-graph changes, not prose-only edits.

## Efficient execution loop

Use **Plan → Act → Observe → Reflect → Improve** for non-trivial work. Define acceptance evidence,
make the smallest reversible change, inspect the diff, run the narrowest meaningful check, correct
root causes and observe again. Stop when the acceptance criteria pass.

### Token-efficient default

Conserve the user's Codex session allowance unless they request exhaustive work or the task's risk
requires deeper investigation. Token efficiency must never override the product invariants,
security rules or applicable completion gates above and below.

- Keep answers and progress updates concise and avoid repeating already established context.
- Search narrowly, read only the relevant source slices and keep tool output bounded.
- Do not use subagents, web research or broad repository exploration unless they materially help
  complete the request.
- Make focused changes without unrelated refactors. Run targeted checks first and run broad suites
  only for broad changes, mandatory gates or unresolved uncertainty.
- Stop when the requested outcome is implemented and verified; do not continue with optional work.
- When model selection is available and the user has not chosen otherwise, prefer Luna with low
  reasoning for routine, well-scoped work. Escalate model capability or reasoning only when task
  complexity, risk or failed evidence warrants it.

- Preserve unrelated work and inspect status before editing.
- Trace sensitive work end to end: both pick endpoints, both payment paths, all price surfaces,
  identity verification, database dialects and denial paths as applicable.
- Start with targeted tests. Run broad suites for broad changes, mandatory gates or unresolved
  uncertainty.
- Keep tool output bounded while preserving exact failure evidence.
- Use subagents only for independent bounded work where parallel execution saves more context than
  coordination costs. Avoid them for small tasks, ordered migrations and shared files.
- Never swallow an upstream failure into an empty result. A failed feed and an empty schedule must
  remain distinguishable.
- For retraining, preserve the required order: scrape results → rebuild cross-league priors → build
  features → train. Confirm pinned ML versions, snapshot representative predictions and diff them
  afterward.

## Coding and interface boundaries

- Put business logic in `nigeria/` or `club/`, not route handlers.
- Keep SQLite and Postgres behavior aligned. Add schema changes through the migration mechanism and
  test both dialect and denial paths where affected.
- Never place a semicolon in a SQL comment.
- In React, place every hook before every early return. Prefer Server Components and isolate client
  hooks in client-only modules.
- Interactive controls come from `web/components/ui/`. Do not add native selects, date/time inputs,
  hand-rolled dropdowns, calendars or pagers; extend shared tokens instead of inlining control
  styles. New controls must be keyboard-operable.
- Use pagination for lists that can exceed roughly 50 rows and reset to page 1 after filtering.
- Distinguish 35 domestic **leagues** from the larger set of **competitions**. Use shared counters,
  pricing snapshots and tier configuration rather than literals in components.

## Required completion gates

Before completion, inspect the final diff and verify every affected surface. Run the narrowest
relevant checks during development, then use the applicable gates:

```bash
python3 -m pytest -q
cd web && npx tsc --noEmit
cd web && npx next build
```

Check the real exit status; piping a gate through `head` reports the wrong process status. UI work
must cover keyboard behavior, focus, labels, contrast, responsive layout, and loading, error and
empty states. Payment work must cover ownership, provider verification, amount floors, duplicate
callbacks and denial paths. Pick work must verify publication timing, ledger writes, grading,
voiding, filtering-before-capping and parity across `/picks` and `/picks/pool` where applicable.

Do not deploy, push or claim production behavior unless the task explicitly includes it. Railway
auto-deploys pushes to `main`; Vercel does not. When deployment is requested, verify the changed
behavior against the live service rather than relying only on deployment status.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
