---
status: implemented
date: 2026-11-20
superseded-by: []
---

# Spec: rule-error-provenance (ts-rules-composer 2.0)

Status: **approved** (owner, 2026-11-20: assumptions 1–7 uncorrected; Open Questions
answered as Resolved Questions 6–7).

Module `rule-error-provenance` of `SPEC-MAP-v2.md`. Depends on
`outcome-rename` and `decisions`; independent of `decision-graph`. Lands on `v2`
and **must land before `v2` merges into `main`**: it changes 1.x rule behaviour,
which after 2.0 would need 3.0.
Sources: `docs/specs/one-pagers/rule-error-provenance.md` (problem and probe),
Codex investigation `/tmp/codex-review-doc-a0dk/review.md` (combinator inventory,
design space; the file is no longer available), `docs/specs/one-pagers/decisions-api-frictions.md` findings 1–2.

## Objective
Let a rule result say "this failed because the check could not run" (an outage, a
timeout, a malformed result) apart from "this failed because the answer is no".
Today the safe rule combinators turn both into the same `{ outcome: "failed", error }`,
so:
- `not(rule)` turns an outage into a **pass** (fail-open), also when nested:
  `not(pipeRules([down]), e)` passes;
- `toolkit.mapOutcome(pipeRules([…, down]), { failed })` reads an outage as a business
  failure and never calls `onErrorCaught`.

- **Users:** anyone composing rules that call services, and every decisions user
  bridging rules with `mapOutcome`.
- **How:** a failed result can carry the original error in an optional `caughtCause`
  field. The library's catch points set it, its combinators keep it or combine it with
  three-valued logic, and `mapOutcome` turns it into `onError` plus one hook call.

Success: every "today" row of the probe table below gives its "after" value; a
business failure behaves exactly as today; `Rule` still assigns to
`Decision<T, "passed" | "failed">`; the `.d.ts` snapshot diff is the new optional field
(plus any JSDoc); every changed existing test is listed in the PR as an intentional
break.

| Into `kyc.mapOutcome(…, { failed: "rejected" })` (onError `manual_review`) | Today | After |
|---|---|---|
| `down` (raw throwing rule) | `manual_review` + hook | same |
| `not(down, e)` / `not(pipeRules([down]), e)` | `verified`, no hook | `manual_review` + hook |
| `pipeRules([isAdult, down])` | `rejected`, no hook | `manual_review` + hook |
| `every([down, ok])` | `rejected`, no hook | `manual_review` + hook |
| `every([down, denied])` | `rejected`, no hook | `rejected`, no hook (settled by `denied`) |
| `oneOf([down, denied])` | `rejected`, no hook | `manual_review` + hook |
| `oneOf([down, passes])` | `verified` | `verified` (settled by `passes`) |
| rule `ifElse` with a throwing predicate | `rejected`, no hook | `manual_review` + hook |
| `withTimeout(slow, 10, "timeout")` timing out | `rejected`, no hook | `manual_review` + hook (cause `"timeout"`) |
| `withFallback(down, passes)` | `verified` | `verified` (failover kept, RQ3) |
| `pipeRules([isAdult])`, applicant is 16 | `rejected` | `rejected` |

## Assumptions (correct me now or I'll proceed)
1. **The field is part of the public type**, on the failed arm of `RuleResult` and
   `PredicateResult`: `readonly caughtCause?: unknown`. Optional, so `pass()`, `fail()`
   and every existing hand-written result stay valid, and `Rule` stays assignable to
   `Decision<T, "passed" | "failed">`. `TError` and the `error` payload are unchanged.
2. **A marked failure** is a result with own `outcome: "failed"` and an **own**
   `caughtCause` property, whatever its value (`throw undefined` is still marked).
   Checks use `Object.hasOwn`, never `!== undefined` or truthiness.
3. **`fail(x)` is always a business failure**, even when `x` is an `Error`. Only the
   library's catch points (below) mark results. No marking constructor is exported
   (Resolved Question 7).
4. **Only failures from code that could not run are marked.** Failures built from
   configuration or deterministic input checks stay unmarked: `not`'s inversion error,
   rule `match`'s default literal and "No matching rule for key", `requireContextRule`'s
   missing-context failure, `validateField`'s missing-value failure.
5. **Decisions also honour the marker on children labelled `"failed"`.** Besides
   `mapOutcome`, any decision combinator in a toolkit that declares `"failed"` (a binary
   toolkit, or e.g. `["denied", "failed", "passed"]`, given raw Rules) treats a child
   result with own `outcome: "failed"` and own `caughtCause` like a thrown child. The
   label is validated against the set first (out-of-set results stay malformed). The
   child then counts as a failed child (SPEC-decisions "Running any decision"), with
   the hook called once with the cause:
   - **selected branch** (decision `ifElse` / `match`): the combinator returns its local
     `onError`;
   - **folds** (`combine` / `combineAll`): the child **contributes** the local `onError`
     to the merge, and a stronger sibling can still win. This closes the D11 gap
   for raw Rules in a binary `combine`. Decision results themselves stay label-only
   (SPEC-decisions assumption 7): a toolkit's own `onError: "failed"` result is still
   unmarked.
6. **Unsafe mode is unchanged**: `errorHandlingMode: "unsafe"` still skips that
   wrapper's normalization, so a raw throw escapes to the next boundary (where
   `mapOutcome` already handles it). A marked result returned by an inner safe wrapper
   keeps its meaning.
7. **`withLazyContext`'s missing `await` is fixed first, outside this module** (a
   standalone `fix:` PR): today an async rule's rejection escapes its `try/catch`.
   This module then marks what that catch handles.

## Tech Stack
TypeScript 6 (strict, `verbatimModuleSyntax`), Vitest 5, Biome, tsdown (ESM + CJS),
attw + publint. Zero runtime dependencies.

## Commands
```
Typecheck:   npm run typecheck
Unit tests:  npm test
Single file: npx vitest run src/lib/combinators/logic/not.spec.ts
Lint/format: npm run check              # 12 warnings + 4 infos are the baseline
Build:       rm -rf dist && npm run build
Dist tests:  CI=true npm run test:dist  # .d.ts snapshot; -u only for this module's type/JSDoc additions
Full gate:   npm run typecheck && npm run check && npm test && rm -rf dist && npm run build && CI=true npm run test:dist
```

## Project Structure
```
src/lib/types/rule-result.ts           → failed arm: readonly caughtCause?: unknown
src/lib/types/predicate-result.ts      → same
src/lib/helpers/result/caught.ts       → internal: caughtFailure(error, cause), isCaught(result)
src/lib/combinators/utility/
  with-safe-error.ts                   → marks throws and malformed/legacy results
  with-safe-predicate.ts               → marks throws and non-boolean results
  with-retry.ts, with-timeout.ts,
  with-memoize.ts, map-error.ts        → policies below
src/lib/combinators/logic/
  not.ts, one-of.ts                    → three-valued rules
  if-else.ts, when.ts, unless.ts       → forward the predicate's cause
src/lib/composition/rule-execution.ts  → every (parallelCollect): three-valued rule
src/lib/helpers/context/with-lazy-context.ts → marks loader/rule failures it catches
src/lib/decisions/run-safely.ts        → toRuleOutcome + child check: re-throw the cause
src/test/rule-error-provenance.spec.ts → the probe table as an integration spec
docs/adr/0001-…                        → toRuleOutcome note
README "Migrating from 1.x"            → the behaviour changes listed under Boundaries
```
`decisions/` reads the field by name inside its existing checks. It imports nothing
new at runtime (import-boundary rule): the rule-side helper lives in `helpers/`, the
decision-side check in `decisions/run-safely.ts`.

## Code Style
Small named functions, double quotes, Biome. No `break` in loops; no inline `typeof`
sprawl (one guard per concern). Sketch:

```ts
// helpers/result/caught.ts (internal)
// Return type inferred as the failed arm only, so it fits RuleResult<E> and
// PredicateResult<E> alike.
export const caughtFailure = <E>(error: E, cause: unknown) =>
  ({ outcome: "failed", error, caughtCause: cause }) as const;

// Assumption 2: both keys own (withSafeError already forwards objects whose
// `outcome` is inherited).
export const isCaught = (result: object): boolean =>
  Object.hasOwn(result, "outcome") &&
  (result as { outcome: unknown }).outcome === "failed" &&
  Object.hasOwn(result, "caughtCause");

// not.ts: an unknown stays unknown
const result = await normalizedRule(input, context);
if (result.outcome === "passed") return fail(error);
return isCaught(result) ? result : pass();

// decisions/run-safely.ts: inside the existing checked callbacks (after the own
// `outcome` and label checks), so runSafely's catch notifies the hook once and the
// caller uses its local onError (mapOutcome returns it; combine merges it)
if (outcome === "failed" && Object.hasOwn(value, "caughtCause")) {
  throw (value as { caughtCause: unknown }).caughtCause;
}
```

## Specified behavior

### Three-valued results
A safe rule result is **T** (`passed`), **F** (unmarked `failed`, a confirmed no) or
**U** (marked `failed`, unknown). A combinator gives a definite answer only when its
known inputs force it whatever the unknowns would have been; otherwise U.

| Combinator | Rule | Result payload and cause |
|---|---|---|
| `not` | T → F (`fail(error)`, unmarked); F → T; **U → U** | U: the child's result object, unchanged |
| `every` (runs all) | any F → F; else any U → U; else T (also when empty) | `error` array as today (every failed payload, input order); U's `caughtCause` = first marked child **in declaration order**, not completion order |
| `oneOf` (stops at first pass) | any T → T; else any U → U; else F; empty → T (as today) | `error` array as today; U's cause = first marked child in order |
| `pipeRules`, `composeRules` | return the first failure **as is** (marker kept); later rules not run | no change needed; tests only |

So `every([down, denied])` is F, but `pipeRules([down, denied])` is U: a fail-fast pipe
never runs the later rule. That asymmetry is deliberate.

### Catch points that mark (set `caughtCause`)
| Where | Marked when | `caughtCause` | `error` payload |
|---|---|---|---|
| `withSafeError` | the rule throws or rejects | the thrown value, by identity | `errorTransform(cause)` as today |
| `withSafeError` | malformed or 1.x-shaped result | the `Error` it already creates (same messages) | `errorTransform(thatError)` as today |
| `withSafePredicate` | the predicate throws, or returns a non-boolean | thrown value / the `Error` it creates | as today |
| either wrapper | the transform throws while building the malformed-result failure (inside the `try`) | the transform's exception (the `catch` path, as today) | `errorTransform(thatException)`, called a second time as today |
| `withRetry` | the final attempt threw or returned a marked failure | that attempt's cause | as today (see below) |
| `withTimeout` | the timer wins | `timeoutError` itself | `timeoutError` |
| `withLazyContext` | the loader or the rule throws (after the `await` fix) | the thrown value | as today |

**`errorTransform` call sequence is preserved.** Both wrappers build the
malformed-result failure inside their `try`, so a transform that throws there is
caught by the same wrapper and called again in the `catch` (row above). Only a
transform that throws **in the `catch`** escapes to the next boundary, as today.

### Combinators that rebuild a result
- **`ifElse`, `when`, `unless`:** a failed predicate result is returned **as is** (once
  narrowed to `"failed"` it is already a rule failure), so its `caughtCause` survives,
  including `undefined` (today `fail(result.error)` drops it). The selected branch's
  result is forwarded.
- **`mapError`:** a marked failure becomes `{ outcome: "failed", error: transform(error),
  caughtCause }` (same cause). Passed and unmarked results as today.
- **`withRetry` (RQ4):** an attempt counts as `"thrown"` when it threw **or** returned a
  marked failure; `retryOn` filters on that, and `shouldRetry` receives the thrown value
  or the `caughtCause`. Unmarked failures count as `"failed"` and pass `.error`, as
  today. **Every failure goes through the existing `retryOn` / `shouldRetry` checks**:
  with the default `retryOn: "both"`, a business failure is retried as today, so a
  throw, then a business failure, then a pass returns the pass. Only a pass, a refused
  retry or exhaustion ends the loop. Terminal failures keep today's payloads and are
  marked iff the final attempt was `"thrown"`, with that attempt's cause by identity.
  For a final marked attempt with `.error = "mapped"` and `caughtCause = outage`:

  | Terminal case | `error` | `caughtCause` |
  |---|---|---|
  | early stop (`retryOn` or `shouldRetry` refuses) | `"mapped"` | `outage` |
  | exhausted, `onExhausted: "last-error"` | `"mapped"` | `outage` |
  | exhausted, default `"max-retries"` | `"MAX_RETRIES_EXCEEDED"` | `outage` |

  For a final attempt that threw, the payload is the thrown value, as today (it is
  also the cause). A final business failure gives the same payloads, unmarked.
- **`withMemoize` (RQ4):** in-flight sharing and caching of passes and business failures
  as today. When a result settles as a marked failure, its cache entry is removed, but
  only if the key still holds **the entry object this call stored**
  (`cache.get(key) === entry`; TTL or `maxSize` may have replaced it, and in unsafe mode
  two calls can return the same promise, so comparing results is not enough). Callers
  already waiting on it still get it. A synchronous marked result (unsafe wrapper) is
  handled too, not only promises. The existing rejected-promise eviction gets the same
  entry check.
- **`withFallback` (RQ3):** unchanged. The fallback runs for any failure the guard
  accepts, marked or not; the guard receives `.error` as today. When the guard refuses,
  the primary result is returned as is (marker kept).

### Forwarders (no code change; covered by integration tests)
`pipeRules`/`composeRules`, rule `match`'s selected case, `withTimeout` when the child
wins, `withMemoize` cache hits, `withTap`, `withDebug`, `inject`, `named`, and
`requireContextRule`/`validateField` when they forward the child. Each returns the
child's marked result **object** unchanged (asserted by identity in a table-driven
integration test).

### Decisions bridge
- **`mapOutcome`:** a returned marked `failed` → local `onError` (override, else
  toolkit); `onErrorCaught` is called **once** with the `caughtCause` by identity. An
  unmarked `failed` → `mapping.failed`; `passed` → `mapping.passed` or the last outcome;
  no hook. Throws, rejections and malformed results as today.
- **Children labelled `"failed"` (assumption 5):** in any toolkit that declares
  `"failed"`, a marked child is a failed child (hook once with its cause): a selected
  `ifElse`/`match` branch gives the local `onError`; in `combine`/`combineAll` it
  contributes the local `onError` to the merge, and a stronger sibling can still win.
- The field is read inside the existing checked callback in `runSafely`, so a throwing
  getter also becomes `onError` (decisions never throw, assumption 4 of SPEC-decisions).
- **Hook scope (RQ2):** only a marked result that reaches a decision is reported. An
  outage inside a settled AND/OR (`every([down, denied])`) is not reported.
- Amends SPEC-decisions' `mapOutcome` rule ("a `failed` the rule returns always gives
  `mapping.failed`") with Resolved Question 8 once this spec is approved.

## Testing Strategy
- **Test-first per slice:** write the new expectations (red: today's fail-open answers),
  then implement (green). The probe table becomes `src/test/rule-error-provenance.spec.ts`
  and is the first red test.
- **Per combinator:** marked vs. unmarked inputs; cause kept by identity; payload
  unchanged; `throw undefined`; custom `errorTransform`; legacy/malformed results.
- **Three-valued tables:** every cell for `not`/`every`/`oneOf`, mixed inputs in both
  orders, `every` with children completing in reverse order (cause still the first
  declared), `not` around each mixed aggregate, double negation of U.
- **Recovery:** retry call counts and `shouldRetry` arguments for thrown, marked and
  business attempts, both exhaustion modes; memoize with concurrent waiters, a marked
  result evicted, a business failure kept, and a stale completion after its entry was
  replaced; timeout result marked with `timeoutError` as cause.
- **Decisions:** `mapOutcome` and a binary `combine` of raw Rules, each with marked /
  unmarked / pass inputs, hook call count and identity; existing decisions specs pass.
- **Types:** `Rule<T>` still assigns to `Decision<T, "passed" | "failed">`; `fail()` and
  `pass()` types unchanged; hand-written results without the field still compile.
- **Existing tests:** tests asserting today's fail-open or business-failure answers for
  caught errors change in the implementing commit, each listed in the PR. The field is
  enumerable (RQ6), so exact-result assertions (`toEqual` / `toStrictEqual`) on caught
  failures change too: a first count finds up to ~45 such assertions in ~15 spec files
  near throw paths. Each slice updates only those on the paths it marks. No other
  existing test changes.
- **Mutation check per slice:** e.g. drop the `isCaught` branch in `not`, or read the
  cause in completion order in `every`; the slice's tests must fail.

## Boundaries
- **Always:** branch off `v2`; red then green; full gate before each commit; list every
  changed existing test and every behaviour change in the PR; keep `decisions/` free of
  runtime imports from `helpers/`/`combinators/`.
- **Ask first:** exporting a marking helper; marking anything not listed above; changing
  `withFallback`'s behaviour; a second hook or a list of suppressed causes; any change to
  `pass`/`fail` signatures or to the `error` payload.
- **Never:** let a decision throw; give `outcome` a third value; change business-failure
  behaviour; update the snapshot to hide anything but this module's additions; merge
  into `main`.

**Behaviour changes for the migration note (all intentional, 2.0 only):** `not` keeps
an unknown result failed; `every`/`oneOf` may return marked failures; `mapOutcome` maps
marked failures to `onError`; rule `ifElse`/`when`/`unless` keep a predicate's cause;
`withRetry` counts marked results as `"thrown"`; `withMemoize` no longer caches outages;
`withTimeout` marks its timeout failure; caught failures carry an enumerable `caughtCause`,
so `toEqual(fail(...))` assertions on caught errors and logs see it (the migration note
shows the fix: assert `outcome`/`error`, or include `caughtCause`). **`caughtCause` is a
reserved name:** a hand-written failure that already has an own `caughtCause` property is
now read as an outage (`onError` and a hook call in decisions, `"thrown"` in `withRetry`,
not inverted by `not`, evicted by `withMemoize`), and a raw Rule returning one as a
decision child is routed to `onError`. **Serialization:** JSON serialization can lose
the marker or the original cause (`undefined`, functions and symbols are dropped, most
`Error` objects become `{}`, a `bigint` makes `JSON.stringify` throw); a spread copy
keeps both.

## Success Criteria
- [x] Every row of the Objective's probe table gives its "after" value
      (`src/test/rule-error-provenance.spec.ts`).
- [x] Every cell of the three-valued tables is tested for `not`, `every`, `oneOf`.
- [x] Each catch point marks with the original cause by identity; the `error` payload is
      unchanged everywhere.
- [x] `mapOutcome` maps a marked failure to `onError` with one hook call; in any toolkit
      declaring `"failed"`, a marked selected branch gives the local `onError` and a
      marked fold child contributes it to the merge (a stronger sibling still wins);
      unmarked failures and passes behave as today.
- [x] Every forwarder returns the marked result object unchanged (identity).
- [x] Retry, memoize and timeout follow RQ4; fallback is unchanged (RQ3).
- [x] `Rule` → binary `Decision` assignability holds; snapshot diff is the field (and
      JSDoc) only.
- [x] README "Migrating from 1.x", ADR 0001 (`toRuleOutcome`), SPEC-decisions RQ8, the
      `mapOutcome` JSDoc (after D12) and the KYC example/spec (the pipe now gives
      `manual_review`) are updated; existing passages that contradict this spec are
      **revised in place**: SPEC-decisions' `mapOutcome` section ("a `failed` … always
      gives `mapping.failed`"), the README `withRetry` section and the `withRetry` JSDoc
      ("a failed result is a deliberate decision"; which failures `retryOn: "thrown"`
      accepts).
- [x] Full gate green; merged into `v2` before the `v2` → `main` merge.

## Open Questions
None.

## Resolved Questions (owner, 2026-11-20)
1. **Field name:** `caughtCause`.
2. **Hook scope:** label only. `onErrorCaught` fires only when a marked result reaches a
   decision; an outage inside a settled AND/OR is not reported.
3. **`withFallback`:** keeps failover. The fallback runs on outages too; its own result
   (marked or not) is returned.
4. **Recovery policies:** `withRetry` treats a marked failure as `"thrown"` (cause to
   `shouldRetry`); `withMemoize` does not keep marked failures; `withTimeout` returns a
   marked failure with `timeoutError` as payload and cause.
5. **Three-valued rules** for `not`, `every`, `oneOf` (and first-failure forwarding for
   the pipes), as specified above (owner, 2026-11-19 discussion).
6. **The field is enumerable** (a plain property, set in the object literal). It shows up
   in `toEqual` and logs, and a `{ ...result }` copy keeps the marker. JSON
   serialization can lose the marker or the original cause (see the migration note). Visible and explicit over quiet; the cost (changed exact-result assertions in
   our and users' tests) goes in the migration note.
7. **No exported marking helper** in this module. `caughtFailure` stays internal; the
   field is documented so third-party wrappers can forward results unchanged. Exporting
   it later is additive.
