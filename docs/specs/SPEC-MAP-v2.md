---
status: implemented
date: 2026-11-18  # approval date not recorded; inferred from the first module's work
superseded-by: []
---

# Capability Map: Decisions & Outcomes (`ts-rules-composer` 2.0)

Status: **approved** (map, branch strategy and type guardrail confirmed by the owner).
Source: `docs/specs/one-pagers/decisions-and-outcomes.md`; draft example `docs/specs/one-pagers/credit-approval.example.ts`.

Goal: ship `ts-rules-composer@2.0.0` with the `status` → `outcome` rename and a
new Decisions API (multi-outcome results such as approved / declined / review),
released together as one major.

| Module id | Responsibility | Depends on |
|---|---|---|
| `outcome-rename` | `status` → `outcome` on `RuleResult`, `PredicateResult`, `pass`/`fail`, every combinator that reads or writes results, tests, README (including a "Migrating from 1.x" section). Adds the normalized `.d.ts` snapshot that guards the public types for the rest of 2.0 | — |
| `decisions` | `Decision`, `DecisionResult`, `Resolver`, `OutcomeOf`; `defineOutcomes(outcomes, { onError })` → `{ outcome, ifElse, match, combine, combineAll, mapOutcome }`; `combine` sequential, `combineAll` parallel (was `combine` modes; SPEC-decisions Resolved Question 5); validation when `defineOutcomes` is called; rule `ifElse`/`match` rebuilt on the decision engine with unchanged signatures | `outcome-rename` |
| `decision-graph` | `outcome` and `combine` graph node types (also covering `combineAll`; how is decided there), `RuleGraph` `version: 2`, `toMermaid` draws outcomes as end nodes; credit policy diagram snapshotted from a test fixture (no new example, owner 2026-11-26); README "Decisions" section | `decisions` |
| `rule-error-provenance` | **Approved (owner, 2026-11-20).** Optional `caughtCause` on failed `RuleResult`/`PredicateResult`, set by the library's catch points; three-valued `not`/`every`/`oneOf`; retry/memoize/timeout policies for caught failures; `mapOutcome` (and binary-toolkit children) map a marked failure to `onError` + one hook call. Changes 1.x rule behaviour, so it must land before `v2` → `main` | `outcome-rename`, `decisions` |

Build order: `outcome-rename` → `decisions` → `decision-graph` and `rule-error-provenance` (either order; both before `v2` → `main`)

## Decisions recorded
- **One release.** Every push to `main` publishes (`publish.yml` runs
  semantic-release on `main`). All 2.0 work therefore goes into a long-lived
  **`v2` branch**. Module PRs target `v2`. One final PR merges `v2` into `main`,
  which publishes `2.0.0`.
- **CI on `v2`.** `v2` is added to the `push` branches in
  `.github/workflows/test.yml` (first task of `outcome-rename`). `publish.yml`
  is not changed, so nothing on `v2` publishes.
- **Major version trigger.** The rename commit carries a `BREAKING CHANGE:`
  footer. The final `v2` → `main` merge must keep that commit (merge commit or
  rebase). If it is squash-merged instead, the squash title must be `feat!:`
  with the `BREAKING CHANGE:` footer, or semantic-release will cut a minor.
- **Type guardrail.** The full B7 contract tests (`api-contract-tests.md`, a local note that is not in the repo)
  are not a prerequisite. Only B7's normalized `.d.ts` snapshot (in
  `test-dist`) is built as part of 2.0, as the first task of `outcome-rename`,
  so the rename itself shows up as a snapshot diff. Every later change to the
  public types does too.
- **Graph format.** `GraphNode` is an exported closed union, so new node types
  are breaking; they ship inside 2.0 and bump `RuleGraph.version` to `2`.

## Out of scope for 2.0
- Migrating a downstream project (separate repo). After 2.0 is published it
  needs its peer range moved to `^2` and its `SPEC-api.md` updated for the
  rename; tracked there, not here.
- Everything in the one-pager's "Not Doing" list.

## Specs
All in `docs/specs/`, written in build order, all approved:
`SPEC-outcome-rename.md` → `SPEC-decisions.md` → `SPEC-decision-graph.md`.
Then `SPEC-rule-error-provenance.md` (approved 2026-11-20).
