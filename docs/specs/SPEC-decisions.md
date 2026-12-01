---
status: implemented
date: 2026-11-18  # approval date not recorded; inferred from the plan review
superseded-by:
  - "SPEC-decision-graph.md (assumption 8, no graph nodes)"
  - "SPEC-rule-error-provenance.md (how a caught failure is read, Resolved Question 8)"
---

# Spec: decisions (ts-rules-composer 2.0)

Status: **approved**, including the callback validation and `match` fallback
decisions recorded under "Resolved Questions".

Module `decisions` of `SPEC-MAP-v2.md`. Depends on `outcome-rename`.
Source: `docs/specs/one-pagers/decisions-and-outcomes.md` (its "Decisions Made" section
is binding here, except where this spec's Resolved Questions supersede it:
Resolved Question 5 makes `combine` sequential only and adds `combineAll` for
parallel, with no `mode` option); draft usage in
`docs/specs/one-pagers/credit-approval.example.ts`.
All changes are **additive** (new exports) except the internal rebuild of rule
`ifElse`/`match`, whose public types must not change. Lands on `v2`.

## Objective
Let a pipeline return one of several declared outcomes (e.g. `declined` /
`review` / `approved`) instead of only passed/failed, composed with the same
plain-function style as rules.

- **Users:** any `ts-rules-composer` user modeling business outcomes: credit
  and transaction approval, KYC, moderation, deployment gates.
- **Why a toolkit:** the outcome set is a business concept that must exist at
  runtime (precedence order, `onError`, validation), and binding it once gives
  typo-checked bare-string branches without per-call type arguments.

Success: the credit example's policy can be written with this module's API and
type-checks; every behavior below has a passing test; the `.d.ts` snapshot
diff shows only additions plus no change to rule `ifElse`/`match`.

## Assumptions (correct me now or I'll proceed)
1. **Correction to the one-pager: `mapOutcome` is a toolkit method**,
   `credit.mapOutcome(rule, { failed, passed? })`. Its `passed` default is "the
   last declared outcome", which only a toolkit knows. A standalone function
   would need the outcome set passed in anyway. The draft example is updated.
2. **`defineOutcomes` uses a `const` type parameter**, so
   `defineOutcomes(["declined", "review", "approved"], …)` infers the literal
   tuple without `as const` (writing `as const` still works).
3. **First definition-time throw in the core.** Nothing in `src/lib` throws
   today. Bad configuration (empty list, duplicates, unknown bare-string
   outcome…) throws a plain `TypeError` with a fixed message when the toolkit
   or combinator is *built*, never when a decision *runs*. No new exported
   error class.
4. **Decisions never throw and have no unsafe mode.** Every failure while
   running (a throw, a rejection, a malformed result, an outcome outside the
   set, a throwing resolver) resolves to `onError`. There is no
   `errorHandlingMode` option: fail-closed is the point of the feature.
5. **Each combinator handles failures of the things it calls directly.** A
   nested combinator has already resolved to an outcome (it never throws), so
   a per-combinator `onError` override applies exactly to that combinator's
   own predicate/accessor/children/resolver. This answers the one-pager's
   nested-override question.
6. **An `onError` outcome joins the merge like any other.** In `combine`, a
   child that fails becomes `onError` (e.g. `review`) and is then merged; a
   `declined` from another child still wins. It does not short-circuit
   anything by itself unless it is final under the resolver.
7. **Results are rebuilt, label-only.** Decision combinators return fresh
   `{ outcome }` objects. Extra fields on a child's result are not carried
   through, so nobody comes to rely on pass-through before reasons exist.
8. **No graph nodes yet.** Decision combinators attach no graph metadata in
   this module (`toGraph` shows them as an opaque leaf on the `v2` branch).
   `decision-graph` adds the nodes. Rule `ifElse`/`match` keep attaching their
   current nodes.
9. **No timeouts.** A decision that never settles hangs the combinator (also
   in `combineAll`, which waits for all). `withTimeout` stays rule-only;
   this is documented.

## Tech Stack
TypeScript 6 (strict, `verbatimModuleSyntax`), Vitest 5 (`expectTypeOf`,
enforced by `npm run typecheck` because specs are in `tsconfig` `include`),
Biome, tsdown (ESM + CJS), attw + publint. Zero runtime dependencies.

## Commands
```
Typecheck:   npm run typecheck          # enforces expectTypeOf / @ts-expect-error
Unit tests:  npm test
Single file: npx vitest run src/lib/decisions/combine.spec.ts
Lint/format: npm run check              # npm run check:fix to apply
Build:       npm run build
Dist tests:  npm run test:dist          # .d.ts snapshot: additions only
Full gate:   npm run typecheck && npm run check && npm test && npm run build && npm run test:dist
```

## Project Structure
```
src/lib/types/decision.ts            → Decision, DecisionResult
src/lib/types/resolver.ts            → Resolver
src/lib/types/index.ts               → re-export the above
src/lib/decisions/
  define-outcomes.ts                 → defineOutcomes, OutcomeToolkit, OutcomeOf, validation
  precedence.ts                      → internal byPrecedence(order): Resolver
  run-safely.ts                      → internal: call a decision/predicate/accessor, map any failure to onError
  branch.ts                          → internal branch engine (shared with rule ifElse)
  switch.ts                          → internal switch engine (shared with rule match)
  combine.ts                         → folds: sequential (combine) / parallel (combineAll)
  (no map-outcome.ts)                → mapOutcome: toolkit method in define-outcomes.ts,
                                       mapping checks in inputs.ts (toMapping),
                                       source check in run-safely.ts (toRuleOutcome)
  *.spec.ts                          → behavior specs, co-located
  decisions.types.spec.ts            → type tests (expectTypeOf / @ts-expect-error)
  index.ts
src/lib/combinators/logic/if-else.ts → becomes a wrapper over decisions/branch.ts
src/lib/combinators/logic/match.ts   → becomes a wrapper over decisions/switch.ts
src/lib/index.ts                     → export defineOutcomes + types
docs/specs/one-pagers/credit-approval.example.ts→ mapOutcome call updated (assumption 1)
```
`decisions/` production files import from `types/` only (type-only), never
from `helpers/` or `combinators/` (the rule combinators import it, not the
other way round). Tightened by the owner from "`types/` and `helpers/`" to
avoid an import cycle; see the plan's import-boundary rule.

## Code Style
Existing conventions: double quotes, 2 spaces, Biome, JSDoc with compiling
`@example`. Internals are small functions; public JSDoc shows the credit
domain:

```ts
/**
 * Picks an outcome from a yes/no question.
 * @example
 * const affordability = credit.ifElse(
 *   (app: CreditApplication) => app.monthlyDebt / app.monthlyIncome > 0.5,
 *   "declined",
 *   "approved",
 * );
 */
ifElse: (predicate, whenTrue, whenFalse, override) => {
  // BUILD: check and copy the arguments (may throw TypeError)
  checkFunction(predicate, "ifElse: predicate");
  const yes = toDecision(set, "ifElse: whenTrue", whenTrue); // bare string → constant decision
  const no = toDecision(set, "ifElse: whenFalse", whenFalse);
  const fallback = localOnError(set, "ifElse", override);
  // RUN: safe call, then the engine only routes on an already checked boolean
  return async (input, context) => {
    const condition = await runSafely(() => predicate(input, context), toBoolean, hook);
    if (!condition.ok) return { outcome: fallback };
    return runDecision(branch(condition.value, yes, no), input, context, fallback);
  };
},
```
(Excerpt of the merged wrapper in `define-outcomes.ts`; layers in ADR 0001.)

## Specified behavior

### Public API (main entry)
```ts
export type DecisionResult<O extends string> = { readonly outcome: O };

export type Decision<TInput, O extends string, TContext = unknown> = (
  input: TInput,
  context?: TContext,
) => DecisionResult<O> | Promise<DecisionResult<O>>;

export type Resolver<O extends string> = {
  /** Merge the outcome so far with the next one. */
  readonly combine: (current: O, next: O) => O;
  /** True when no later outcome can change the result (sequential stops). */
  readonly isFinal: (current: O) => boolean;
};

type Branch<TInput, O extends string, TContext> = O | Decision<TInput, O, TContext>;
type Override<O extends string> = { readonly onError?: O };

export interface OutcomeToolkit<O extends string> {
  /** Declaration order = precedence, strongest first. */
  readonly outcomes: readonly O[];
  readonly onError: O;

  /** Typed result builder for hand-written decisions, like pass()/fail(). */
  outcome(outcome: O): DecisionResult<O>;

  /** Built-in resolvers bound to this toolkit's order (Resolved Question 7). */
  readonly resolvers: {
    readonly strongestWins: Resolver<O>;  // the default; same object
    readonly runEveryCheck: Resolver<O>;  // same combine, isFinal always false
  };

  ifElse<TInput, TContext = unknown>(
    predicate: Predicate<TInput, TContext>,
    whenTrue: Branch<TInput, O, TContext>,
    whenFalse: Branch<TInput, O, TContext>,
    options?: Override<O>,
  ): Decision<TInput, O, TContext>;

  match<TInput, TKey extends PropertyKey, TContext = unknown>(
    accessor: (input: TInput, context?: TContext) => TKey | Promise<TKey>,
    cases: Partial<Record<TKey, Branch<TInput, O, TContext>>>,
    defaultCase: Branch<TInput, O, TContext>,
    options?: Override<O>,
  ): Decision<TInput, O, TContext>;

  combine<TInput, TContext = unknown>(           // sequential, stops early
    decisions: readonly [Decision<TInput, O, TContext>, ...Decision<TInput, O, TContext>[]],
    options?: Override<O> & {
      readonly resolver?: Resolver<O>;           // default: precedence
    },
  ): Decision<TInput, O, TContext>;

  combineAll<TInput, TContext = unknown>(        // parallel, runs every child
    decisions: readonly [Decision<TInput, O, TContext>, ...Decision<TInput, O, TContext>[]],
    options?: Override<O> & {
      readonly resolver?: Pick<Resolver<O>, "combine">; // default: precedence
    },
  ): Decision<TInput, O, TContext>;

  mapOutcome<TInput, TContext = unknown>(
    rule: Decision<TInput, "passed" | "failed", TContext>, // every Rule fits
    mapping: { readonly failed: O; readonly passed?: O },  // passed default: last outcome
    options?: Override<O>,
  ): Decision<TInput, O, TContext>;
}

export type OutcomeOf<T> = T extends OutcomeToolkit<infer O> ? O : never;

export declare function defineOutcomes<const T extends readonly [string, ...string[]]>(
  outcomes: T,
  options: {
    readonly onError: T[number];
    /** Called with every failure that was turned into an onError outcome. */
    readonly onErrorCaught?: (error: unknown) => void;
  },
): OutcomeToolkit<T[number]>;
```

### `defineOutcomes`
- Throws `TypeError` when: `outcomes` is not an array, is empty, contains a
  non-string or an empty string, or contains duplicates; `options.onError` is
  missing or not in `outcomes`.
- `"passed"` / `"failed"` are allowed. `defineOutcomes(["failed", "passed"], …)`
  is a binary toolkit whose `combine` accepts raw Rules directly.
- The returned toolkit and its `outcomes` array are frozen. The input array is
  copied, so mutating it later changes nothing.

### Running any decision (shared by all combinators)
A callback that throws, rejects or returns a malformed value maps to the
combinator's local `onError` (override, else toolkit). Validate the result
according to the callback's contract:

- Child decisions return an object with an own `outcome` key whose value is
  a declared label. `mapOutcome` checks against `"passed" | "failed"` before
  mapping into the destination toolkit. A `"failed"` that also has an own
  `caughtCause` (a caught failure, SPEC-rule-error-provenance) is a failure
  of the call: its cause is treated as thrown (Resolved Question 8).
- Predicates and `resolver.isFinal` return a boolean; no truthiness coercion.
- Accessors return a string, number or symbol. Invalid keys do not run the
  default branch.
- `resolver.combine` returns a declared label directly.

Predicates, accessors and child decisions may be async; validate their awaited
values. Resolver methods are synchronous. Decision combinators never throw or
reject during evaluation.

**`onErrorCaught`:** when given, it is called once per failure mapped to
`onError`, with the thrown/rejected value, or with a `TypeError` describing a
malformed or out-of-set result. It is called synchronously before the outcome
is used. It never changes the outcome. If it throws, or returns a rejected
promise, that is swallowed. `defineOutcomes` throws `TypeError` if it is given
and is not a function.

### `outcome(o)`
Returns `{ outcome: o }`. Throws `TypeError` for an `o` outside the set (JS
callers); TypeScript rejects it at compile time.

### `ifElse`
Evaluates `predicate`; `true` → `whenTrue`, `false` → `whenFalse`. Both
branches are required. A bare-string branch is validated when `ifElse` is
called (unknown outcome → `TypeError`) and becomes a constant decision.

### `match`
`match` validates every supplied own case and the required `defaultCase` at
construction. Each must be a declared label or a decision function; any
other value (including explicit `undefined`) throws `TypeError` immediately.
At evaluation, a valid accessor key selects its own case via `Object.hasOwn`.
Only a missing own key uses `defaultCase`: an inherited `toString` is a miss,
while an explicitly supplied own `toString` is a match.

### `combine` and `combineAll`
Two methods, not a `mode` option (owner, 2026-11-19, Resolved Question 5).
- `decisions` must be a non-empty array of functions (`TypeError` otherwise).
- **`combine` (sequential):** run in order. The result so far starts as the first
  child's outcome. After each step: `current = resolver.combine(current, next)`;
  stop as soon as `resolver.isFinal(current)` is true. It is checked before
  starting each later child (so also after the first child when another
  follows); with a single child it is never called. Remaining children are
  not called.
- **`combineAll` (parallel):** start all children at once, wait for all to
  settle (each failure already mapped to `onError`, so nothing rejects), then
  fold with `resolver.combine` in **declaration order** (deterministic,
  independent of completion order). Its resolver needs only `combine`;
  `isFinal` is never read (a full `Resolver` is accepted).
- **Default resolver (precedence):** `combine(a, b)` returns whichever appears
  first in `outcomes`; `isFinal(a)` is true only for `outcomes[0]`. It is
  exposed as `toolkit.resolvers.strongestWins` (the same object).
- **`toolkit.resolvers.runEveryCheck`:** the same `combine`, with `isFinal`
  always `false`, so a sequential `combine` calls every child (for an audit
  trail). In `combineAll` it behaves like the default.
- `toolkit.resolvers` and both members are frozen. Each toolkit has its own,
  bound to its declared order.
- A custom resolver that throws, or returns an outcome outside the set,
  resolves the whole `combine` / `combineAll` to `onError`.

### `mapOutcome`
Calls the rule **without** `withSafeError` wrapping: a returned unmarked
`{ outcome: "failed" }` → `mapping.failed` (a marked one → `onError`, see
below); `{ outcome: "passed" }` →
`mapping.passed`, or the last declared outcome when `passed` is omitted or
`undefined` (any other supplied value, `null` included, must be a declared
outcome); a throw, rejection or malformed result **from the supplied rule** →
`onError`. So an outage that reaches `mapOutcome` as a throw or rejection is
never mistaken for a rule failure. A returned `failed` is read by provenance
(Resolved Question 8): an **unmarked** one (built with `fail()`, a business
"no") gives `mapping.failed`; a **marked** one (an own `caughtCause`, e.g. a
default `"safe"` `pipeRules` whose child threw) gives `onError` and calls
`onErrorCaught` with the cause, exactly as if the rule had thrown it. So an
outage normalized upstream is no longer mistaken for a rule failure either,
and outage-prone calls can go in a pipe. The rule's `error` is discarded
(label-only v1). The rule (a function) and the
`mapping` values are validated when `mapOutcome` is called (Resolved
Question 6).

### Rule `ifElse` / `match` rebuilt on the engines
`if-else.ts` and `match.ts` call `decisions/branch.ts` and
`decisions/switch.ts`, passing rule-specific behavior: missing else → `pass()`,
predicate failure → `fail(predicateErrorTransform(...))`, branch
normalization through `getNormalizedRule(s)` (safe/unsafe modes unchanged),
`match`'s non-function default → `fail(defaultCase)`, no match →
`fail("No matching rule for key: …")`. They keep their `attachNode` calls.
**Exported signatures and every existing `ifElse`/`match` test stay
unchanged.**

## Pre-implementation type check

Checked the declarations above with TypeScript 6.0.3 in strict mode, using
copies of the built package declarations with the result-field rename and
the graph overloads from `SPEC-decision-graph.md`. Findings:

| Question | Compiler result |
|---|---|
| Is a Rule a binary Decision? | Yes, including a Rule with a domain error and a typed context. Binary `combine([rule])` compiles; credit `combine([rule])` is rejected. |
| Does an inline predicate need a parameter annotation? | `const d: Decision<App, CreditOutcome> = credit.ifElse(app => …, "review", "approved")` infers exactly `App`. Without a contextual result, typed predicate or typed branch, the input is `unknown`. No toolkit-level input parameter is needed. |
| Do string branches weaken inference? | A typed predicate plus string branches preserves `App`; misspelled branches and misspelled `outcome()` arguments are rejected. |
| Are outcome literals preserved? | Without `as const`, `OutcomeOf<typeof credit>` is exactly the three labels. An out-of-set `onError` is rejected. |
| Does `match` infer keys? | A sync or async accessor returning a literal union accepts a partial case map. A misspelled key in an inline object literal is rejected for the tested async accessor; omitting the default fails. This is not an exact-key guarantee for variables or broad `string` accessors. |
| Does `mapOutcome` preserve the call contract? | A Rule with an object error and custom context maps to exactly `Decision<App, CreditOutcome, Ctx>`; the error type does not appear in the result. |
| Which graph overload wins? | Compiler signature inspection selected the first (Rule) overload for raw Rules and the Decision overload for credit decisions, for both functions. The existing `test-dist/exports.spec.ts` consumer source compiled against the prototype as both `.mts` and `.cts`. |
| Can the rule wrappers keep their signatures? | Yes. In a scratch source copy, delegating branch selection and case dispatch to result-generic helpers produced byte-identical `tsc` declarations for both wrappers before/after extraction. Keep normalization, fallback and error handling in the wrappers; sharing a routing helper does not require sharing decision failure semantics. |

The complete credit draft compiled against those declarations, including its
`toMermaid` call. These are design checks, not evidence of runtime behavior or
a packaged 2.0 release; retain the implementation gates below.

## Testing Strategy
- **Type tests first** (`decisions.types.spec.ts`), since they validate the
  one-pager's riskiest assumptions:
  - `Rule<T>` assigns to `Decision<T, "passed" | "failed">`; a binary toolkit's
    `combine` accepts it; `credit.combine([rawRule])` is `@ts-expect-error`.
  - `credit.ifElse(p, "aproved", "review")` and `credit.outcome("aproved")`
    are `@ts-expect-error`.
  - `OutcomeOf<typeof credit>` is `"declined" | "review" | "approved"`;
    `defineOutcomes` infers literals without `as const`.
  - **Inline-predicate spike:** check whether
    `const d: Decision<App, CreditOutcome> = credit.ifElse((app) => app.age > 18, "review", "approved")`
    infers `app: App` from the annotated result. Record the outcome in this
    spec. If it works, nothing changes; if not, propose a toolkit-level input
    type before continuing (ask first, it changes the API).
    **Outcome (D2, 2026-11-19): works.** In the real implementation the
    inline predicate's `app` is exactly `App` (asserted with `expectTypeOf`
    inside the predicate in `decisions.types.spec.ts`, enforced by
    `npm run typecheck`). No toolkit-level input type is needed.
- **Behavior specs per method**, test-first, including: every failure path in
  "Running any decision" → `onError`; override vs toolkit `onError`; nested
  override scope (assumption 5); sequential early stop (spy: later children
  not called after `declined`, still called after `review`); `combineAll` calls
  all children and folds in declaration order even when completion order is
  reversed; custom resolver incl. throwing / out-of-set results; `match` with
  `"toString"` and missing keys; `mapOutcome` throw → `onError` vs unmarked `failed` →
  `mapping.failed` vs marked `failed` → `onError` (hook gets the cause); every `TypeError` case in `defineOutcomes` and the
  builders; returned results carry no extra fields; `onErrorCaught` receives
  each mapped failure once, cannot change the outcome, and a throwing or
  rejecting hook is swallowed.
- **Boundary cases:** a predicate or `isFinal` returning `"false"`, and an
  accessor returning `null`, each produce the local `onError` and notify the
  hook once. Invalid predicates/accessors run no branch. An own case set to
  `undefined` throws at construction even if never selected. Exercise both an
  own and an inherited `toString` case to distinguish selection from fallback.
- **Engine refactor guard:** existing `if-else`/`match` specs and
  `src/test/*` pass unchanged; `.d.ts` snapshot diff contains additions only
  (new types and `defineOutcomes`), nothing under `ifElse`/`match`.
- **Example check:** `docs/specs/one-pagers/credit-approval.example.ts`, copied
  temporarily into `examples/` with imports pointed at `../src/lib` and the
  `toMermaid` import and call commented out, passes `npm run typecheck` (it
  is moved for real, with `toMermaid`, in `decision-graph`). The exact steps
  and the one fixture fix are in plan task D9 and in Success Criteria.
  **Superseded (owner, 2026-11-26):** the fixture does not move to
  `examples/`. `decision-graph` turns it into a type-checked test fixture,
  `src/test/decision-graph.spec.ts` (its task G6), which compiles it with
  `toMermaid` and snapshots the diagram.

## Boundaries
- **Always:** branch off `v2`; type tests before implementation; keep
  `decisions/` free of imports from `combinators/`; run the full gate before
  each commit; `feat:` commit titles (additive).
- **Ask first:** any change to an existing exported signature; adding a
  toolkit-level input type (spike outcome); exporting `byPrecedence` or other
  internals; adding options not listed here (e.g. timeouts).
- **Never:** merge into `main`; let a decision combinator throw or reject at
  run time; change rule `ifElse`/`match` behavior or their tests to make the
  refactor pass; update the `.d.ts` snapshot to hide an unintended change.

## Success Criteria
- [x] All public API above exported from the main entry, with JSDoc examples
      that compile. (Checkpoint C, #44: every `@example` is copied into
      `jsdoc-examples.spec.ts`.)
- [x] Type tests pass under `npm run typecheck`, including the
      `@ts-expect-error` cases; inline-predicate spike outcome recorded here
      (D2: works, see "Testing Strategy").
- [x] Every behavior in "Specified behavior" has a passing test (D1–D8
      acceptance criteria, #36–#44).
- [x] Rule `ifElse`/`match` run on the shared engines; their existing tests
      and `src/test/*` pass unchanged (#38, #40).
- [x] `.d.ts` snapshot diff: additions only against the pre-module baseline
      (`3a39781..5445fa8`; the only replaced lines are the public type export
      list, once in `.d.ts` and once in `.d.cts`, re-added with the new
      names). Per PR, one approved removal: #43
      removed `combine`'s interim `mode?: "sequential"` option, which was
      never released (Resolved Question 5).
- [x] Credit example type-checks when placed in `examples/`.
      **Superseded (owner, 2026-11-26):** no move to `examples/`; the
      remaining `toMermaid` part is verified by `decision-graph` task G6, a
      type-checked fixture in `src/test/decision-graph.spec.ts`.
      **Policy part done (D9, 2026-11-19); `toMermaid` part handed to
      `decision-graph`.** A temporary copy in `examples/` (imports pointed at
      `../src/lib`; the `toMermaid` import and call commented out, as the plan's
      D9 specifies) passed `npm run typecheck` on `v2` after
      #44. Running it printed the five outcomes in its comments. The copy was
      deleted. One fixture line was stale and was updated first (owner):
      section 8 used `combine(…, { mode: "parallel" })`, now
      `credit.combineAll([bureauScore, fraudRisk])` per Resolved Question 5.
      `decision-graph` owns compiling the intact fixture, with `toMermaid`
      (superseded: in G6's test fixture, not `examples/`).
      **Done (G6, 2026-11-28):** `src/test/decision-graph.spec.ts` compiles the
      policy with `toMermaid`, snapshots its diagram and checks the declined run.
- [x] Full gate green (D9 on `v2` at `5445fa8`).

## Deferred after 2.0
Recorded 2026-11-22 from `docs/specs/one-pagers/decisions-api-frictions.md` (D13).
Each item is out of scope for 2.0 and has a workaround that works today.
- **Rule reasons and a per-child audit trail** (frictions 4, 5). Results
  are label-only and a resolver cannot see which child produced an
  outcome. Workaround: put a per-run recorder in `context`, and wrap the
  built decisions so that each one writes its label (and, for rules, the
  `error`) to the recorder before it returns.
- **Decision timeouts** (friction 12, assumption 9). A decision that never
  settles keeps its combinator pending. Workaround: set the deadline in
  the service adapter (for example `AbortSignal.timeout(ms)`), so the call
  rejects and the combinator maps the rejection to `onError`.
- **A shared policy builder for examples and specs** (friction 13). The
  specs copy each example's policy because the examples run on import.
  Add a builder only if the copies drift; D11 keeps them in sync by hand.

### Dropped
- **Input-dependent `onError` overrides** (friction 7). Branch on the input
  with `ifElse` and give each branch its own override, as the insurance
  example does for small claims.
- **Dynamic mappings in `mapOutcome`** (friction 8). Call `mapOutcome` once
  per mapping on the same rule.
- **A threshold DSL** (friction 9). A hand-written decision is short and
  type-checked; the short form (parameter annotation only) removes the
  `Decision<…>` boilerplate.
- **A toolkit-level input type** (friction 10). Annotate the top-level
  accessor or predicate; nested predicates infer from it (D11).
- **A self-reference helper** (friction 11).
  `onErrorCaught: (error): void => …` already compiles.

## Resolved Questions
1. **Error visibility:** `defineOutcomes` takes an optional `onErrorCaught`
   hook (specified above), so an outage that becomes `review` is still
   observable.
2. **`match` cases** stay `Partial<Record<…>>`; the required default is the
   catch-all. Exhaustiveness checking is not offered.
3. **Callback validation:** malformed results use local `onError` rather than
   coercion, so a truthy non-boolean cannot silently select a branch or stop a fold.
4. **`match` fallback:** only a missing own key takes the default. Invalid
   configured cases fail at construction so the default cannot hide a policy error.
5. **Parallel is its own method** (owner, 2026-11-19, during D7 / PR #43):
   `combineAll` instead of `combine(…, { mode: "parallel" })`. Parallel
   never calls `isFinal`, so as an option it forced custom resolvers to
   supply a method that is ignored; a separate method takes a
   `combine`-only resolver. It also matches the rule side, which names the
   strategy (`every` parallel, `pipeRules` sequential). `combine` drops
   `mode` (it only ever accepted `"sequential"`).
6. **`mapOutcome` checks its rule at build time** (owner, 2026-11-19, during
   D8 / PR #44): a non-function `rule` throws
   `mapOutcome: rule must be a function` when `mapOutcome` is called, before
   the mapping is checked. Same as the D7 `checkFunction` precedent for the
   `ifElse` predicate and `match` accessor; without it, a bad rule would only
   show up as `onError` on every input.
7. **Built-in resolvers are toolkit members** (owner, 2026-11-19; D14,
   friction 6): `toolkit.resolvers.strongestWins` and
   `toolkit.resolvers.runEveryCheck`. Members, not standalone exports,
   because they need the declared order. Not a `stopEarly` option on
   `combine` (Resolved Question 5 removed mode-style options). No "weakest
   wins", voting or quorum: weakest wins waits for a use case (additive
   later), and voting cannot be expressed by the pairwise `Resolver` shape.
8. **Caught failures are outages, not "no"s** (owner, 2026-11-20;
   SPEC-rule-error-provenance, P1): a `"failed"` result with an own
   `caughtCause` is a failure of the call. `mapOutcome` maps it to `onError`
   and calls `onErrorCaught` with the cause (`toRuleOutcome` re-throws it via
   `throwIfCaught`). In any toolkit that declares `"failed"`, a child labelled
   `"failed"` that carries one is treated the same way (`toLabel`): a selected
   `ifElse`/`match` branch gives the local `onError`, and a `combine` /
   `combineAll` child contributes the local `onError` to the merge (it does not
   end the combinator, so a stronger sibling still wins). Unmarked failures and
   passes behave as before. The decision side reads the field by name; it does
   not import the rule-side helpers.
