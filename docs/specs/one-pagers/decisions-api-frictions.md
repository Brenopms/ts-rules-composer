# Decisions API: frictions found while writing the D10 examples

> Findings recorded while `SPEC-decisions.md` was being implemented, later a
> source for `SPEC-rule-error-provenance.md`; historical.

Source: writing `examples/{content-moderation,kyc-onboarding,insurance-claim}.example.ts`
and their specs in `src/test/` (PR #45, branch `test/decision-examples`), against the
API in `docs/specs/SPEC-decisions.md` as merged on `v2` (#36–#44).
Every item below was hit in real code; file references point at it.

**Where each finding went** (recorded 2026-11-22):

| Finding | Status | Where |
|---|---|---|
| 1 | Fixed | D11 (#46): insurance `paperwork` hook and zero-receipts vs outage test |
| 2 | Fixed | D12: `mapOutcome` JSDoc narrowed; fully solved by `SPEC-rule-error-provenance` |
| 3 | Fixed / open | D11 (#46): neutral hook wording; `info` argument is an open question in `SPEC-decision-graph` |
| 4, 5 | Deferred | `SPEC-decisions` "Deferred after 2.0" (recorder in `context`) |
| 6 | Fixed | D12: run-every-check recipes in JSDoc; D14 adds `toolkit.resolvers` |
| 7, 8 | Dropped | `SPEC-decisions` "Dropped" |
| 9, 10 | Fixed / dropped | D11 (#46): short-form leaf, no nested annotations; DSL and toolkit input type dropped |
| 11 | Dropped | `SPEC-decisions` "Dropped" |
| 12, 13 | Deferred | `SPEC-decisions` "Deferred after 2.0" |

## Outages can hide

1. **A binary toolkit hides an outage one level down.** `insurance-claim.example.ts`
   section 2: `paperwork = defineOutcomes(["failed", "passed"], { onError: "failed" })`
   with no `onErrorCaught`. A document-store outage becomes `failed`, then
   `claims.mapOutcome(documentsComplete, { failed: "investigate" })` makes it
   `investigate`. The `claims` hook never fires, and the outage looks exactly like
   missing receipts. Same shape as the `pipeRules` trap (#2). Each toolkit needs its
   own hook, and the inner toolkit's `onError` decides what the outer one sees.
   (Asserted in `src/test/insurance-claim.spec.ts`, "fails closed on a document store outage".)

2. **The `pipeRules` + `mapOutcome` trap needs a comment every time.**
   `kyc-onboarding.example.ts` sections 3–4 and the credit fixture: a default
   (`"safe"`) `pipeRules` turns a child's throw into `failed`, which `mapOutcome` reads
   as a business failure. Outage-prone calls must be mapped on their own. The mutation
   that wraps the sanctions rule in `pipeRules` broke only one of 14 KYC tests: it's easy
   to get wrong and hard to notice.

3. **`onErrorCaught` receives only the error.** No input, no indication of which
   combinator/child failed, no outcome it was mapped to. The moderation log line
   (`content-moderation.example.ts` section 1) can't name the failing classifier; the
   insurance audit trail can't link the error to the claim.

## The reasons are lost

4. **Results carry only the label.** KYC rules have messages ("Applicant must be an
   adult", "Document has expired"); `mapOutcome` discards the rule's `error` (spec,
   `mapOutcome` section; assumption 7). The example can only print `rejected`. The
   insurance audit trail is a side array pushed from inside hand-written decisions.
   Deliberate v1 choice, but the first thing a KYC or claims user would ask for.

5. **The resolver can't tell which child produced what.** `resolver.combine(current, next)`
   never receives the first child's outcome as `next`, and gets no index or name, so an
   audit resolver can't record the trail itself.

## Repetition

6. **"Run every check" means re-implementing precedence.** `insurance-claim.example.ts`
   section 6: `byPrecedence` is internal (`src/lib/decisions/precedence.ts`), so keeping
   the default merge but dropping the early stop required
   `rank = claims.outcomes.indexOf(...)` and a hand-written `combine`.

7. **An `onError` override can't depend on the input.** Section 5: for "small claims pay
   on a duplicate-service outage", `claims.ifElse(isDuplicate, "deny", "pay")` is written
   twice, differing only in `{ onError: "pay" }`, with an outer `ifElse` on amount. An
   override on the outer `ifElse` does nothing because its children never throw
   (assumption 5): correct, but surprising.

8. **The same rule wrapped twice for different mappings.** `kyc-onboarding.example.ts`
   section 5 builds `mapOutcome(isDocumentAuthentic, …)` once for the driver's-licence
   case and once for the default.

9. **Hand-written decisions take boilerplate.** Each needs `type XOutcome = OutcomeOf<typeof x>`,
   a `Decision<Input, XOutcome>` annotation, and `x.outcome(...)` around the result.
   Score → outcome thresholds (moderation toxicity, credit bureau score) are a hand
   chain of `if`s every time.

10. **Predicates/accessors need parameter annotations** (`(post: Post) =>`) unless the
    result is annotated. I annotated inside `match` cases defensively without checking
    whether contextual inference reaches nested `ifElse` there.

## Smaller

11. **A toolkit can't reference itself in its own options** (e.g. `onErrorCaught` logging
    `moderation.onError`): TypeScript's self-referencing initializer error.

12. **No timeouts** (assumption 9). A hanging classifier hangs `combineAll`. Not hit, but a
    moderation pipeline needs its own timeout wrapper.

13. **Specs copy the example policy** because examples run an IIFE on import; the copies
    can drift. Convention, not API.
