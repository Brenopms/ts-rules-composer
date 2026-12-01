# Rule errors lose their origin before they reach decisions

> Written before `SPEC-rule-error-provenance.md`; historical. Correction: the
> default `errorTransform` keeps an `Error` object as is. It does not turn it
> into its message.

Status: idea, not specified. Found while discussing the D10 frictions
(`docs/specs/one-pagers/decisions-api-frictions.md`, findings 1–2). Branch `test/decision-examples`
on top of `v2` (`5445fa8`, #44).

## Problem

Decisions keep an outage apart from a business failure: a throw becomes `onError` and
`onErrorCaught` is called (SPEC-decisions, "Running any decision", `mapOutcome`). Rules
do not. In the default (`"safe"`) mode the rule combinators normalize every child
through `withSafeError` (`src/lib/combinators/utility/with-safe-error.ts`, reached via
`src/lib/helpers/safety/get-normalized-rule(s).ts`). It turns a throw, or a malformed
result, into `fail(errorTransform(error))`. The default `errorTransform` keeps objects
but turns an `Error` into its `message` string. After that, the `RuleResult` cannot say
"this failed because something threw". `mapOutcome` sees only the normalized result.

## Evidence (probe run with `npx tsx`, 2026-11-19)

```ts
const down: Rule<number> = async () => { throw new Error("service down"); };
const kyc = defineOutcomes(["rejected", "manual_review", "verified"], {
  onError: "manual_review", onErrorCaught: (e) => console.log("hook:", String(e)),
});
```

```
not(down)                                   → { outcome: 'passed' }
oneOf([down, () => pass()])                 → { outcome: 'passed' }
kyc.mapOutcome(not(down), { failed: "rejected" })  → { outcome: 'verified' }   (no hook call)
kyc.mapOutcome(down,      { failed: "rejected" })  → { outcome: 'manual_review' } + hook
```

| Path into a decision | An outage becomes | `onErrorCaught` |
|---|---|---|
| a throwing rule straight into `mapOutcome` | `onError` (correct) | called |
| `pipeRules` / `every` / safe rule `ifElse` / `match` → `mapOutcome` | `mapping.failed` (fail-closed, but read as a business failure) | not called |
| `not(...)` → `mapOutcome` | `passed` → approve (**fail-open**) | not called |
| a binary `["failed", "passed"]` toolkit → `mapOutcome` | `mapping.failed` | only the inner toolkit's hook, if it has one |

`not` is the dangerous case: negating a check whose service is down turns "unknown" into
"yes". Wrapping in a pipe does not help: `not(pipeRules([down]))` also passes.

## Options considered so far

1. **Docs only.** Warn in the `mapOutcome` JSDoc (plan D12) about safe pipes and `not`.
   Cheap; depends on users never making a fail-open mistake.
2. **Fix `not` locally.** `not` catches itself and never inverts a caught error. Small,
   but `not(pipeRules([down]))` still passes: the pipe normalized first.
3. **Mark caught failures (current recommendation).** When `withSafeError` catches, it
   attaches the original error to the `fail` result, e.g. a read-only `thrown` field.
   - Rule combinators carry the marker: `every` merges it, `not` keeps a marked failure
     as a failure (never inverts it), etc.
   - `mapOutcome` maps a marked `failed` to `onError` and calls `onErrorCaught` with the
     original error (not its message).
   - Rule-only users see no change except the corrected `not`.
   Cost: a new field on `RuleResult`; every rule combinator that builds a new result must
   carry it; `not`'s 1.x behaviour changes (a semantic break). Proposed as its own small
   module in `SPEC-MAP-v2.md` (e.g. `rule-error-provenance`), decided before 2.0 ships,
   because 2.0 already changes `RuleResult` (`status` → `outcome`).
   Open questions: field name/shape; how `every` / `oneOf` merge marked and unmarked
   failures (proposal: a confirmed business failure beats an outage); whether
   `withFallback`, `withRetry`, `withMemoize`, `withTimeout` treat marked failures
   differently (retry outages only? never memoize them?).
4. **Push outage-prone logic into decisions.** A binary toolkit with a "weakest wins"
   resolver behaves like `oneOf` with correct error handling. Argues for that resolver
   later; does not help existing rule pipelines.
