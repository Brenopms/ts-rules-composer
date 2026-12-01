---
status: implemented
date: 2026-11-18  # approval date not recorded; date of Checkpoint C
superseded-by:
  - "MIGRATING.md (the migration guide is no longer a README section)"
---

# Spec: outcome-rename (ts-rules-composer 2.0)

Status: **done** (Checkpoint C approved 2026-11-18; v2 @ 3a39781). Was **approved** (owner confirmed: snapshot created in this module;
unsafe-mode caveat documented only; migration guide is a README section, no
`MIGRATION.md`; `withSafeError` validates `outcome` values, approved after the PR #32 review).

Module `outcome-rename` of `SPEC-MAP-v2.md`. Source: `docs/specs/one-pagers/decisions-and-outcomes.md`.
This is the only **breaking** module of 2.0. It lands on the `v2` branch, never
directly on `main`.

## Objective
Rename the result discriminant from `status` to `outcome` everywhere the
library reads or writes results, so that `RuleResult` and the upcoming
`DecisionResult` share one field and every Rule is structurally a
`Decision<T, "passed" | "failed">`.

- **Users:** every 1.x consumer (about 1.4k downloads/month at time of writing)
  who reads `result.status` or hand-writes result objects. Users who only
  build results with `pass()`/`fail()` and branch on them through combinators
  are affected only where they read the field themselves.
- **Why now:** 2.0 is the only cheap moment. Shipping Decisions on `status`
  and renaming later would make users migrate the Decisions API twice.

Success: the library, tests, README and type declarations use `outcome`; the
`.d.ts` snapshot diff shows only the rename; the full gate is green; behavior
is otherwise identical.

## Assumptions (correct me now or I'll proceed)
1. **The `.d.ts` snapshot moves to the start of this module**, not `decisions`.
   The map puts it in `decisions`, but creating it first means the rename's
   effect on the public types is itself visible as a snapshot diff, which is
   the best review aid this module can have. Same work, earlier.
2. **`withSafeError` gives 1.x-shaped results a specific error.** Today it
   accepts any object with a `status` key. After the rename, a JS user's
   hand-written `{ status: "passed" }` would already fail as "did not return
   RuleResult", but that message hides the cause. A result that has `status`
   and no `outcome` gets the message `Invalid rule - returned a 1.x result
   ({ status }); 2.0 results use { outcome }` instead. TypeScript users get a
   compile error before this matters.
   It also stops trusting the key alone (added after the PR #32 review):
   today any object with the key passes through, so `{ outcome: "denied" }`
   would be forwarded and read as "not failed" by `every`. A result is kept
   only if `outcome` is `"passed"`, or `"failed"` with an `error` key;
   anything else gets the existing "did not return RuleResult" failure.
3. **Unsafe mode is not protected, and that is documented, not fixed.** With
   `errorHandlingMode: "unsafe"` there is no `withSafeError` wrapper, so a
   1.x-shaped `{ status: "failed" }` reads as `outcome === undefined`. Checks
   written as `=== "failed"` (`rule-execution`, `mapError`, `withFallback`)
   would treat it as passed, i.e. fail **open**. Only plain-JS users skipping
   types can hit this. The migration note says so in bold; adding runtime
   checks to the unsafe path would contradict its purpose.
4. ~~**The shape check stays a presence check**~~ (`"outcome" in result`).
   Superseded by assumption 2 after the PR #32 review: `withSafeError` now
   checks the value (`"passed"`, or `"failed"` with `error`). Validating a
   Decision's own outcome set still belongs to `decisions`.
5. **Historical documents are not rewritten**: `docs/ideas/*` and `tasks/*`
   keep `status`. `genDocs/` is regenerated
   by `npm run generate-docs`, never hand-edited.

## Tech Stack
TypeScript 6 (strict, `verbatimModuleSyntax`), Vitest, Biome, tsdown (ESM +
CJS, `platform: "neutral"`), attw + publint, semantic-release
(conventionalcommits). Zero runtime dependencies.

## Commands
```
Typecheck:     npm run typecheck
Unit tests:    npm test
Single file:   npx vitest run src/lib/helpers/result/pass.spec.ts
Lint/format:   npm run check            # npm run check:fix to apply
Build:         npm run build            # attw/publint must stay green
Dist tests:    npm run test:dist        # includes the new .d.ts snapshot
Update snap:   npm run test:dist -- -u  # only for an intended type change
Rename check:  grep -rn "status" src test-dist README.md   # see allowlist below
```

## Project Structure (files this module touches)
```
.github/workflows/test.yml              → add `v2` to push branches
test-dist/dts-snapshot.spec.ts          → NEW: normalized .d.ts snapshot (B7 layer 2)
src/lib/types/rule-result.ts            → RuleResult: status → outcome (+ JSDoc)
src/lib/types/predicate-result.ts       → PredicateResult: status → outcome (+ JSDoc)
src/lib/types/rule.ts                   → JSDoc example only
src/lib/helpers/result/pass.ts, fail.ts → constructors + JSDoc
src/lib/combinators/utility/with-safe-error.ts     → shape check + 1.x message
src/lib/combinators/utility/with-safe-predicate.ts → writes PredicateResult
src/lib/combinators/utility/map-error.ts, with-retry.ts
src/lib/combinators/logic/{when,unless,if-else,not,one-of,with-fallback,every}.ts
src/lib/composition/rule-execution.ts
src/**/*.spec.ts, src/test/*.spec.ts, test-dist/*.ts → assertions
README.md                               → result examples, type block, testing tip,
                                          NEW "Migrating from 1.x" section
```

**Allowlist (must keep `status`; not result fields):**
- `src/lib/combinators/logic/match.ts:42,47`: example uses a domain field
  `order.status` and the string `"Invalid status"`.
- `src/lib/combinators/utility/with-retry.ts:40`: `error.statusCode`.
- `README.md:332`: `type APIError = { status: number }`.
- `with-safe-error.ts`: the new 1.x detection reads `"status" in result` on
  purpose.
- `with-safe-error.spec.ts`: the 1.x-shaped test inputs and the message.
- `README.md` "Migrating from 1.x": its before/after, regex and caveat text.

## Code Style
Existing conventions: double quotes, 2 spaces, Biome-formatted, JSDoc
`@example`s that compile. The change is mechanical; keep `as const` and
readonly fields exactly as they are:

```ts
export type RuleResult<TError = string> =
  | { readonly outcome: "passed" }
  | { readonly outcome: "failed"; readonly error: TError };

export const pass = <TError = string>(): RuleResult<TError> =>
  ({ outcome: "passed" }) as const;
```

```ts
// with-safe-error.ts
if (result && typeof result === "object") {
  if ("outcome" in result) return result;
  if ("status" in result) {
    return fail(errorTransform(new Error(LEGACY_RESULT_MESSAGE)));
  }
}
```

## Specified behavior
- `RuleResult` and `PredicateResult` use `outcome` with exactly the same
  literal values (`"passed"`, `"failed"`), readonly-ness, and `error` /
  `value` fields as before.
- `pass()` returns `{ outcome: "passed" }`; `fail(e)` returns
  `{ outcome: "failed", error: e }`.
- Every combinator branches on `outcome` with the same logic it used on
  `status`. No combinator changes behavior for 2.0-shaped results.
- `withSafeError`: a result whose `outcome` is `"passed"`, or `"failed"` with
  an `error` key, is returned as is; a result with `status` and no `outcome`
  becomes `fail(errorTransform(new Error(<1.x message>)))`; anything else
  (including an unknown `outcome` value or `"failed"` without `error`) keeps
  today's "did not return RuleResult" failure.
- No exported name, signature arity, generic parameter or default changes;
  only the field name inside the two result types.

## Testing Strategy
- **First, the `.d.ts` snapshot** (`test-dist/dts-snapshot.spec.ts`), per B7:
  snapshot every built `dist/*.d.ts` and `dist/*.d.cts`, sorted, with tsdown
  chunk hashes (`rule-C3RlYflY`) replaced by a placeholder. Commit it against
  1.x **before** any rename, then confirm it is stable across two clean builds.
- **Then the rename, test-first:** update `pass`/`fail` specs to expect
  `outcome` (red), rename (green), then the combinator specs, then the
  integration suites in `src/test/`.
- **New tests:** `withSafeError` returns the 1.x message for `{ status: "passed" }`
  and for `{ status: "failed", error }`; a valid result with both keys is
  returned unchanged; `{ outcome: "denied" }` and `{ outcome: "failed" }`
  (no `error`) get the "did not return RuleResult" failure, including when
  wrapped rules run through `every`.
- **Snapshot review:** after the rename, `npm run test:dist -- -u` once; the
  diff must contain only `status` → `outcome` lines.
- **Full gate:** `npm run typecheck && npm run check && npm test && npm run build && npm run test:dist`.

## Boundaries
- **Always:** work on a branch off `v2`; keep behavior identical apart from the
  field name and the 1.x message; run the full gate before each commit; use a
  `feat!:` title and a `BREAKING CHANGE:` footer on the rename commit, with a
  one-line migration instruction.
- **Ask first:** any change beyond adding `v2` to `test.yml`; touching
  `publish.yml` or `.releaserc`; renaming anything other than the result
  discriminant; editing files on the allowlist.
- **Never:** merge into `main`; publish; hand-edit `genDocs/` or `dist/`;
  update the `.d.ts` snapshot to hide a change you didn't intend; delete or
  skip a test to get green.

## Success Criteria
- [x] `test.yml` runs on pushes to `v2`.
- [x] `.d.ts` snapshot exists, was committed against 1.x, and is stable across
      two clean builds.
- [x] `grep -rn "status" src test-dist README.md` returns only allowlist hits.
- [x] The `.d.ts` snapshot diff for the rename contains only `status` →
      `outcome` changes.
- [x] `withSafeError` tests for 1.x-shaped results and for invalid `outcome`
      values pass.
- [x] README "Migrating from 1.x" section covers: the rename with a
      before/after snippet, a find-and-replace hint, the `withSafeError`
      message, and the unsafe-mode fail-open caveat in bold.
- [x] Full gate green on Node versions in CI.
- [x] Rename commit has `feat!:` and a `BREAKING CHANGE:` footer.

## Resolved Questions
1. The `.d.ts` snapshot is created at the start of this module (assumption 1).
2. The unsafe-mode fail-open caveat is documented only; no runtime guard
   (assumption 3).
3. The migration guide is a README section; there is no `MIGRATION.md`.
