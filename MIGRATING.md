# Migrating from 1.x to 2.0

Back to the [README](./README.md).

2.0 has three changes that can affect 1.x code:

1. [Result field renamed from status to outcome](#result-field-renamed-from-status-to-outcome): every reader of `.status` changes.
2. [Diagrams and graph JSON](#diagrams-and-graph-json): `toGraph` JSON is `version: 2`; rule diagrams are unchanged.
3. [Caught failures (outages) stay unknown](#caught-failures-outages-stay-unknown): a thrown error is no longer an ordinary `fail(...)`.

## Result field renamed from status to outcome

2.0 renames the result field `status` to `outcome`. The values (`"passed"`, `"failed"`) and the `error` field stay the same. No other export, signature or option was renamed.

```ts
// 1.x
if (result.status === "failed") console.log(result.error);
const custom: RuleResult = { status: "passed" };

// 2.0
if (result.outcome === "failed") console.log(result.error);
const custom: RuleResult = { outcome: "passed" };
```

If you only build results with `pass()` and `fail()` and never read the field yourself, you have nothing to change.

**Find and replace.** Search for `status` next to `"passed"` or `"failed"`, for example with the regex `\bstatus(\s*(?::|===?|!==?)\s*)(["'])(passed|failed)\2` and the replacement `outcome$1$2$3$2`. Review each match: don't rename domain fields that happen to be called `status`, such as `order.status` or an HTTP `status`. In TypeScript, run your typecheck afterwards; it flags the uses the regex missed, such as `switch (result.status)`, on values typed as `RuleResult` or `PredicateResult`. It can't flag values typed `any` (for example from `JSON.parse`) or forced with `as`.

**Error for 1.x results.** In the default `safe` mode, a rule that still returns `{ status: ... }` fails with:

```text
Invalid rule - returned a 1.x result ({ status }); 2.0 results use { outcome }
```

**Unsafe mode does not check results. With `errorHandlingMode: "unsafe"`, a `pipeRules`, `composeRules` or `every` pipeline skips a 1.x `{ status: "failed" }` result and can return a pass, so the check fails open.** The compiler catches this only for results it can type-check. If a rule is plain JavaScript, or returns a value typed `any` or forced with `as`, finish the rename before you use unsafe mode.

## Diagrams and graph JSON

Rule diagrams from `toMermaid` are unchanged. `toGraph` JSON is now `version: 2` and has three new node kinds, `outcome`, `mapOutcome` and `combine`; a decision graph also carries `outcomes` and `onError`. Code that switches over `GraphNode` kinds exhaustively must handle the new ones.

## Caught failures (outages) stay unknown

In 1.x, a rule that threw became an ordinary `fail(...)`, so an outage looked like a "no". In 2.0, a failure the library builds from a caught error carries the caught value as **`caughtCause`**, and the combinators keep it apart from a business failure built with `fail()`. The `error` payload is the same as in 1.x everywhere.

| Where | 2.0 behaviour |
|---|---|
| `withSafeError`, `withSafePredicate`, safe-mode combinators | A throw, a rejection or a malformed result gives `{ outcome: "failed", error, caughtCause }`. |
| `withTimeout` | The timeout failure is caught: `error` and `caughtCause` are both `timeoutError`. A child that finishes first is returned unchanged. |
| `withLazyContext` | A loader or rule throw is caught: the same message as `error`, the thrown value as `caughtCause`. |
| `not` | Still inverts a business failure, but returns a caught failure unchanged: an unknown result is not a pass. |
| `every` / `oneOf` | May return a caught failure. `every` does when an outage isn't settled by a business failure; `oneOf` does when nothing passed and a child had an outage. The cause is the first outage in declaration order. |
| rule `ifElse` / `when` / `unless` | A throwing predicate's failure keeps its cause. |
| `mapError` | Maps `error` and keeps the cause. |
| `withFallback` | Unchanged: the fallback runs for outages too, under the same `onlyFallbackOn` guard (it receives `error`). If the guard refuses, the caught failure is returned unchanged. |
| `withRetry` | A caught failure counts as `"thrown"`: `retryOn: "failed"` no longer retries it, `retryOn: "thrown"` does, and `shouldRetry` receives its `caughtCause`. The final failure is caught if the last attempt was thrown or caught. |
| `withMemoize` | Caught failures are evicted once they settle, so the next call runs the rule again. Business failures are still cached. |
| `defineOutcomes` toolkits | `mapOutcome` maps a caught failure to `onError` and calls `onErrorCaught` with the cause, instead of `mapping.failed`. In a toolkit that declares `"failed"`, a caught child labelled `"failed"` gives the local `onError` (or contributes it to a `combine` / `combineAll` merge, where a stronger sibling can still win). |

For an outage a rule combinator already caught, `onErrorCaught` fires only if the caught failure reaches the decision. An outage inside an `every` that a business failure settles is not reported. Throws, rejections and malformed results inside the decision itself call it as before.

**Exact assertions.** `caughtCause` is a plain, enumerable property, so it shows up in `toEqual`, `toStrictEqual` and logs. Assert the parts, or include the cause:

```ts
// 1.x
expect(await rule(input)).toEqual(fail("Bank auth timeout"));

// 2.0
const result = await rule(input);
expect(result.outcome).toBe("failed");
expect(result).toEqual({ ...fail("Bank auth timeout"), caughtCause: "Bank auth timeout" });
```

**`caughtCause` is a reserved name.** Don't build a failure with your own `caughtCause` property: the library reads it as an outage (`onError` and a hook call in decisions, `"thrown"` in `withRetry`, not inverted by `not`, evicted by `withMemoize`). A raw rule that returns one as a decision child is routed to `onError` too.

**Serialization.** JSON can lose the marker or the original cause: `undefined`, functions and symbols are dropped (so `caughtCause: undefined` disappears), most `Error` objects become `{}`, and a `bigint` makes `JSON.stringify` throw. A spread copy (`{ ...result }`) keeps both.
