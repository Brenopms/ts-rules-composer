# Decisions & Outcomes (ts-rules-composer 2.0)

> Written before `SPEC-MAP-v2.md` and its module specs; historical. Where they
> differ, the specs are newer.

## Problem Statement
How might we let a composed pipeline return one of several domain outcomes
(approved / declined / review) instead of only passed/failed, without giving up
the plain-function composition style of `Rule`, and while keeping every existing
Rule usable?

## Recommended Direction
Ship **2.0** with two changes. First, rename the result field: `RuleResult`
becomes `{ outcome: "passed" } | { outcome: "failed"; error }` (and
`PredicateResult` follows). Second, introduce `Decision<TInput, O, TContext>`, a
function that returns `DecisionResult<O> = { readonly outcome: O }`. Because both
use the same field, **every Rule is already a `Decision<T, "passed" | "failed">`**,
with no adapter. The result is an object, not a bare string, so reasons and a
trace can be added later as non-breaking fields.

Decisions get **their own combinators**, and existing rule combinators keep
their current signatures. Everything decision-specific hangs off a toolkit that
declares the outcome set once, as a runtime value:
`defineOutcomes(["declined", "review", "approved"] as const, { onError: "review" })`.
The toolkit provides `outcome()`, `ifElse()`, `match()` and `combine()`, all
bound to that outcome set. Branches can be bare outcome strings and are still
checked for typos at compile time, and the input type is inferred from each
predicate. `OutcomeOf<typeof credit>` gives the type back for annotations.
Unlike their rule counterparts, decision `ifElse` and `match` **require** an
else branch and a default, because a decision must always say what happens
when nothing matches. `onError` is required once on the toolkit (fail-closed,
declared next to the outcome set) and can be overridden per combinator.
`credit.outcome("review")` builds a typed result (`{ outcome: "review" }`) for
hand-written decisions, the way `pass()`/`fail()` do for rules.
`mapOutcome(rule, { failed, passed? })` turns any rule into a decision; `passed`
defaults to the last declared outcome, which under precedence means "no
objection".

Internally the decision combinators are the single implementation, and the rule
`ifElse` and `match` become thin wrappers over them. That is option 5 in the
internals, while the public API stays two families. Combinators that merge
error payloads (`every`, `oneOf`, `composeRules`, `pipeRules`) stay rule-only
until reasons exist. The decision table idea is dropped: nested `ifElse` and
`match` already express it.

```ts
const credit = defineOutcomes(["declined", "review", "approved"] as const, {
  onError: "review",
});
type CreditOutcome = OutcomeOf<typeof credit>;

const policy = credit.combine([
  mapOutcome(sanctionsCheck, { failed: "declined" }), // passed -> "approved"
  credit.ifElse(isHighRiskNewAccount, "review", "approved"),
]); // sequential; credit.combineAll([...]) runs all at once (was { mode: "parallel" })
```

## Decisions Made
- **Field name is `outcome`**, on `RuleResult`, `PredicateResult` and
  `DecisionResult`. Breaking, so this is 2.0.
- **Two combinator families.** Rule combinators accept only `Rule` and keep
  their signatures. Decision combinators accept any `Decision`, rules included.
- **Branching lives on the toolkit only** (`credit.ifElse`, `credit.match`).
  No standalone `decideIf`. Plain generic functions would need every type
  argument written on every call (TypeScript can't infer some while you supply
  others), would compile typos if the type argument were left out, and
  `combine` needs a runtime outcome list anyway.
- **`combine` supports both modes in 2.0.** `sequential` (default) runs in
  order and stops as soon as the top-precedence outcome appears. `parallel`
  runs everything and **waits for all to settle** before merging: no
  background work left running, no errors silently dropped.
  > **Superseded (owner, 2026-11-19, SPEC-decisions Resolved Question 5):**
  > the two modes are two methods. `combine` is sequential only (no `mode`);
  > `toolkit.combineAll` runs everything and waits for all. The semantics
  > above are unchanged.
- **`onError` is required on `defineOutcomes`** and can be overridden per
  combinator.
- **`defineOutcomes` validates when it's called:** it throws on an empty list,
  duplicates or non-strings. `"passed"`/`"failed"` are allowed
  (`defineOutcomes(["failed", "passed"])` is a binary toolkit that raw Rules
  plug into directly). At runtime, an outcome outside the declared set is
  treated as an error and resolves to `onError`.
- **Precedence stops early without configuration.** Only the top outcome can
  stop a sequential precedence run. A custom resolver controls this through
  `isFinal`.
- **`credit.outcome()` is a typed result builder, not a fixed-outcome
  decision.** Bare strings already cover fixed-outcome branches in
  `ifElse`/`match`; what hand-written decisions need is a typo-checked way to
  return a result. (Found while writing the credit example.)
- **`mapOutcome`'s `passed` defaults to the last declared outcome.** Writing
  `passed: "approved"` on every individual check read as if that check approved
  the whole application. The lowest outcome really means "no objection", so
  `mapOutcome(isEligible, { failed: "declined" })` is the normal form; `passed`
  can still be given explicitly. (Found while writing the credit example.)

## Key Assumptions to Validate
- [ ] **Rule ⊂ Decision holds after the rename.** Test: a type test
      (`expectTypeOf`) showing a `Rule<T>` assigns to
      `Decision<T, "passed" | "failed">` and is accepted by a binary toolkit's
      `combine`, and that a raw Rule is a type error in `credit.combine`.
- [ ] **Toolkit methods infer the input type and check outcome strings.** Test:
      type tests where `credit.ifElse(p, "aproved", "review")` fails,
      `Predicate<Tx>` infers `Tx`, and nested branches type-check.
- [ ] **Inline predicates don't each need a type annotation.** The draft
      example writes `(app: CreditApplication) =>` on every lambda, which is
      noisy across nested branches. Test: type tests for (a) contextual
      inference from an annotated result
      (`const d: Decision<App, CreditOutcome> = credit.ifElse(app => …)`), and
      (b) binding the input type on the toolkit. Pick whichever infers
      reliably; if neither does, accept the annotations.
- [ ] **Rule `ifElse`/`match` can wrap the decision engine with the published
      `.d.ts` unchanged.** Test: lock the current signatures with API contract
      tests first (`api-contract-tests.md`, a local note that is not in the repo), then refactor.
- [ ] **New graph node types (`outcome` leaf, `combine`/`combineAll`; was "`combine` with its mode") don't
      break consumers of the graph.** Test: check whether the node type union
      is exported or closed. If it is, adding to it belongs in 2.0's breaking
      notes.
- [ ] **The credit example reads like a business policy.** Test: write
      `examples/credit-approval.example.ts` *before* the implementation,
      README-first.

## MVP Scope
**In (2.0):**
- `status` → `outcome` rename across `RuleResult`, `PredicateResult`, helpers,
  combinators, docs, tests and examples, released under a `BREAKING CHANGE:`
  footer
- `Decision`, `DecisionResult`, `Resolver<O> = { combine, isFinal }`,
  `OutcomeOf<T>`
- `defineOutcomes(outcomes, { onError })` → `{ outcome, ifElse, match, combine }`,
  with validation when it's called
- `combine`: precedence (declaration order) by default, custom resolver
  supported; ~~`mode: "sequential" | "parallel"`~~ sequential `combine` plus
  parallel `combineAll` (Resolved Question 5)
- Decision `ifElse` (else required) and `match` (default required), accepting
  bare outcome strings or decisions as branches
- `mapOutcome(rule, { failed, passed? })`, with `passed` defaulting to the
  last declared outcome
- `credit.outcome(o)` as a typed result builder
- Rule `ifElse`/`match` reimplemented on the decision engine, signatures
  unchanged
- `toMermaid`: outcome leaves drawn as end nodes, plus a `combine` node
- `examples/credit-approval.example.ts`, a README section and a migration note

**Out:** everything in Not Doing.

## Not Doing (and Why)
- **Decision table builder.** It's sugar over nested `ifElse`/`match`. Add it
  only if users complain about nesting.
- **Standalone `decideIf`/`decideMatch`.** The toolkit methods do the same
  thing with better inference and no silent widening.
- **Outcome-generic `every`/`oneOf`/`composeRules`/`pipeRules`.** They merge
  error payloads, which a label-only result can't hold. Waits on reasons.
- **Reasons and trace on `DecisionResult`.** Deferred on purpose. The object
  shape keeps them non-breaking.
- **Early resolution in parallel `combine`.** It would leave calls running in
  the background and drop their errors. Revisit if `AbortSignal` support lands.
- **Widening pass-through decorators (`withDebug`, `withTap`, `withMemoize`) to
  decisions.** Each one needs checking. Widening later is non-breaking.
- **Decision versions of `withTimeout`/`withRetry`/`withFallback`.** They create
  results themselves (a timeout, exhausted retries), so each needs its own
  design for which outcome to return.
- **Score/weight-based combining.** A custom resolver can do it. No built-in
  until someone asks.
- **Making `Rule` itself generic over outcomes.** That's the full option 5 in
  the public API, and it would break every combinator signature. The internal
  engine gets the benefit without that cost.
- **Migrating a downstream project onto Decisions.** It's a separate decision for
  that repo. 2.0 only requires its peer range to move to `^2` and its spec to
  follow the rename.

## Open Questions
- How does `onError` interact with an override when combinators are nested:
  does an inner override apply only to failures inside that combinator?
  (Likely yes; confirm in the spec.)
- Does a custom resolver in `parallel` mode merge in declaration order or
  completion order? (Declaration order keeps results deterministic.)
