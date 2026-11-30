# ts-rules-composer

**Write business rules as small TypeScript functions. Combine them into decisions that can answer more than
yes or no. Get a diagram of the logic for free.**

For the code that decides who gets approved, which orders ship and what goes to manual review: the logic
that usually grows into nested `if/else` nobody can explain to the product owner.

```mermaid
flowchart TD
  input([input])
  root{"debt above 50#37;"}
  root_ifTrue(["declined"])
  root_ifFalse{"debt above 35#37;"}
  root_ifFalse_ifTrue(["review"])
  root_ifFalse_ifFalse(["approved"])
  input --> root
  root -->|"yes"| root_ifTrue
  root -->|"no"| root_ifFalse
  root_ifFalse -->|"yes"| root_ifFalse_ifTrue
  root_ifFalse -->|"no"| root_ifFalse_ifFalse
```

Nobody drew that flowchart. `toMermaid(decideLoan)` generated it from the code below, and a test in this repo
checks that the picture still matches:

```ts
import { defineOutcomes, named } from "ts-rules-composer";

type Loan = { debtToIncome: number };

const loan = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});

const debtAbove = (percent: number) =>
  named(
    `debt above ${percent}%`,
    (app: Loan) => app.debtToIncome > percent / 100,
  );

const decideLoan = loan.ifElse(
  debtAbove(50),
  "declined",
  loan.ifElse(debtAbove(35), "review", "approved"),
);

await decideLoan({ debtToIncome: 0.2 }); // { outcome: "approved" }
await decideLoan({ debtToIncome: 0.4 }); // { outcome: "review" }
await decideLoan({ debtToIncome: 0.6 }); // { outcome: "declined" }
```

| What you get | What it means for you |
| --- | --- |
| Rules are plain functions | No classes, no DSL, no engine to boot. Test them like any other function. |
| Answers beyond pass/fail | `"declined" \| "review" \| "approved"`, checked by the compiler. A typo in a label won't compile. |
| An outage is not a "no" | A check that crashes or times out gives the answer you chose (here `"review"`), never a silent decline. |
| The code draws its own diagram | Paste `toMermaid(...)` output into a pull request, a wiki or a README. |
| Sync and async mix freely | A math check and a paid API call sit side by side in one list. |
| No runtime dependencies | ESM and CommonJS, Node 22+. |

## Install

```sh
npm install ts-rules-composer
```

📖 **Full API guide: [docs.example.com](https://docs.example.com)** <!-- TODO: replace with the real Mintlify docs URL -->

## Why: the bug hiding in your `catch`

Here is a loan check that looks fine:

```ts
async function decideLoan(app: Applicant): Promise<string> {
  try {
    if (app.debtToIncome > 0.5) {
      return "declined";
    }
    const score = await creditBureau.score(app.applicantId);
    if (app.debtToIncome > 0.35 || score < 650) {
      return "review";
    }
    return "approved";
  } catch {
    return "declined";
  }
}
```

Look at the `catch`. When the credit bureau times out, a good applicant gets a rejection letter. A broken
service is treated as a "no". The types don't catch it, the tests don't catch it unless someone thought to
test it, and a "no" looks normal, so nobody notices.

Now add the same bureau check to the `decideLoan` from the top of this page:

```ts
type Applicant = Loan & { applicantId: string };

const bureauScore = named("credit bureau score", async (app: Applicant) => {
  const score = await creditBureau.score(app.applicantId); // may throw
  return score >= 650 ? loan.outcome("approved") : loan.outcome("review");
});

const decideApplicant = loan.combine([decideLoan, bureauScore]);
```

Same policy, minus the bug. If the bureau throws, `await decideApplicant(app)` gives `onError`, which is
`"review"`: a person takes a look, and nobody is wrongly declined. It's `combine` that catches the failure;
calling `bureauScore` on its own would still reject, like any async function. `combine` runs the checks in order and keeps the strongest answer. It stops at the first
`"declined"`, so an applicant with too much debt never costs you a bureau call.

## Two building blocks

There are only two kinds of things. Everything else in the library is a way to combine them.

| | **Rule** | **Decision** |
| --- | --- | --- |
| Answers | yes or no | one of *your* labels |
| Returns | `{ outcome: "passed" }` or `{ outcome: "failed", error }` | `{ outcome: "review" }` |
| Make one with | `pass()` / `fail(error)` | `defineOutcomes([...labels])` |
| Combine with | `pipeRules`, `every`, `oneOf`, `when`, ... | `combine`, `combineAll`, `ifElse`, `match` |
| Typical use | validation, guardrails | approvals, triage, routing |

Both are plain functions of `(input, context?)`, sync or async. `mapOutcome` turns a rule into a decision, so
you can start with rules and grow into decisions.

## Rules: yes or no

A **rule** takes your input and returns `pass()`, or `fail(reason)`.

```ts
import { fail, pass, type Rule } from "ts-rules-composer";

type Order = { items: string[]; total: number; country: string };

const hasItems: Rule<Order> = (order) =>
  order.items.length > 0 ? pass() : fail("Cart is empty");

hasItems({ items: [], total: 0, country: "US" });
// { outcome: "failed", error: "Cart is empty" }
```

That's the whole contract. A rule can be `async`, and the error can be any type: a string (the default), a
code, an object.

### Combine rules

Three ways to put rules together, run on the same bad order:

```ts
import { every, oneOf, pipeRules } from "ts-rules-composer";

const underLimit: Rule<Order> = (order) =>
  order.total <= 10_000 ? pass() : fail("Total over limit");

const shipsThere: Rule<Order> = (order) =>
  ["US", "GB"].includes(order.country)
    ? pass()
    : fail(`We don't ship to ${order.country}`);

const badOrder = { items: [], total: 20_000, country: "FR" };

await pipeRules([hasItems, underLimit, shipsThere])(badOrder);
await every([hasItems, underLimit, shipsThere])(badOrder);
await oneOf([hasItems, underLimit])(badOrder);
```

| | `pipeRules` | `every` | `oneOf` |
| --- | --- | --- | --- |
| Runs | in order, one at a time | all at once | in order, one at a time |
| Stops | at the first failure | never | at the first pass |
| Passes when | all pass | all pass | any passes, **or the list is empty** |
| `error` on failure | the first one: `"Cart is empty"` | all of them, as an array | all of them, as an array |
| Reach for it when | later checks are costly or depend on earlier ones | you want every problem at once (forms) | there are several acceptable ways in |

A combined rule is just another rule, so you can nest them as deep as you like. Combined rules always return
a promise, so `await` them.

Branching works the same way: `when(predicate, rule)` runs the rule only when the predicate (a plain
`true`/`false` function) says yes, and passes otherwise. `unless` is the opposite, `ifElse(predicate, ruleA,
ruleB)` picks one, `match(getKey, { key: rule })` picks by key, and `not(rule, error)` flips a rule.

## Decisions: one of your labels

Yes or no is often not enough. A loan is approved, declined, *or sent to a person*. A **decision** returns one
**outcome**: a label from a list you declare once.

```ts
import { defineOutcomes, type OutcomeOf } from "ts-rules-composer";

const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});
type CreditOutcome = OutcomeOf<typeof credit>; // "declined" | "review" | "approved"
```

That list is a ranking: **the label you declare first is the strongest.** When checks disagree, the strongest
outcome wins, and `combine` stops as soon as it sees the first label, because nothing can outrank it.

| Check results, in order | `credit.combine([...])` gives |
| --- | --- |
| approved, approved, approved | approved |
| approved, review, approved | review |
| approved, declined, *(not run)* | declined, and stops there |

`onError` is the outcome you get when a check breaks instead of answering. More on that [below](#an-outage-is-not-a-no).

`credit` is a toolkit of builders that only accept your labels:

| Builder | Does |
| --- | --- |
| `credit.ifElse(predicate, whenTrue, whenFalse)` | a yes/no question with two outcomes (or nested decisions) |
| `credit.match(getKey, { key: outcome }, default)` | pick an outcome by key |
| `credit.combine([...decisions])` | one at a time, strongest wins, stops at the first label |
| `credit.combineAll([...decisions])` | all at once, strongest wins |
| `credit.mapOutcome(rule, { failed, passed? })` | turn a rule into a decision |
| `credit.outcome("review")` | the result value, for decisions you write by hand |

```ts
// CreditApplication, isAdult and isSupportedCountry: see src/test/helpers/credit-policy.ts.
const employment = credit.match(
  (app: CreditApplication) => app.employment,
  { employed: "approved", self_employed: "review", unemployed: "declined" },
  "review", // any other value
);

const eligibility = credit.mapOutcome(pipeRules([isAdult, isSupportedCountry]), {
  failed: "declined",
});
```

> [!NOTE]
> Rules have their own `ifElse` and `match`. Same idea, different branches: `ifElse(predicate, ruleA, ruleB?)`
> picks between **rules** (no else means pass), while `credit.ifElse(predicate, "declined", "approved")` picks
> between **outcomes** and needs both. And `mapOutcome` turns a pass into the *last* declared outcome
> (`"approved"` here) unless you set `passed`.

## An outage is not a "no"

An **outage** is a check that couldn't answer at all: it threw, its service was down, it timed out. Picture
a Friday afternoon when the sanctions API starts timing out. Hand-written code usually treats that like a
failed check, and good customers get declined for an hour. Here the two stay apart:

```ts
const isNotSanctioned: Rule<CreditApplication> = async (app) =>
  (await sanctionsService.isListed(app.applicantId))
    ? fail("Applicant is on a sanctions list")
    : pass();

const sanctions = credit.mapOutcome(isNotSanctioned, { failed: "declined" });
```

| The sanctions service... | Typical `try/catch` code | `sanctions` |
| --- | --- | --- |
| says "clear" | approved | `approved` |
| says "listed" | declined | `declined` |
| throws or is down | crash, or declined by accident | **`review`** (your `onError`) |

How it works:

- **Rules** turn a throw into a failure that remembers it was caught: `{ outcome: "failed", error, caughtCause }`,
  where `caughtCause` is the original thrown value. A `fail(...)` you return never has it. The catching is done
  by combinators (`pipeRules`, `every`, `withTimeout` and friends), not by the rule itself; pass
  `{ errorHandlingMode: "unsafe" }` to let throws propagate.
- **Decisions built with the toolkit** (`ifElse`, `match`, `combine`, `combineAll`, `mapOutcome`) never throw.
  A broken predicate, a crashed child check or a caught failure all become `onError`. A decision you write by
  hand is a plain function, so it can still throw when called on its own; put it inside a toolkit builder to
  get the protection.
- **A real "no" still wins.** During an outage, if another check says `"declined"`, the answer is `"declined"`.

Hear about outages, and pick a different fallback for a single check:

```ts
const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
  onErrorCaught: (error) => logger.warn("credit check failed", error),
});

// Compliance wants this one to fail closed: if the lookup breaks, decline.
const strictSanctions = credit.mapOutcome(
  isNotSanctioned,
  { failed: "declined" },
  { onError: "declined" },
);
```

Give a flaky service a second chance, and retry **only outages**: a "listed" answer is a real answer, and
asking again won't change it.

```ts
import { withRetry, withTimeout } from "ts-rules-composer";

const sturdySanctions = credit.mapOutcome(
  withTimeout(
    withRetry(isNotSanctioned, {
      attempts: 3,
      retryOn: "thrown",
      onExhausted: "last-error",
    }),
    2_000,
    "sanctions check timed out",
  ),
  { failed: "declined" },
);
```

Still down after three tries, or slower than two seconds? That's an outage, so the answer is `"review"`. The two
seconds limit how long the caller waits, not the work: the timeout doesn't stop the retry loop, so retries
already in progress can still call the service after the caller has its answer.

> [!WARNING]
> By default a caught failure's `error` is the thrown `Error` object, even when your rule's error type is
> `string`. Pass `errorTransform: (e) => String(e)` to a combinator, or use `mapError`, if you need strings.

## The code draws its own diagram

`toMermaid` reads the structure you built. It never runs your checks or calls your services, so it's safe to
call anywhere: a test, a docs script, a debug endpoint.

```ts
import { named, pipeRules } from "ts-rules-composer";
import { toMermaid } from "ts-rules-composer/mermaid";

const checkout = pipeRules([
  named("has items", hasItems),
  named("total under 10k", underLimit),
  named("we ship there", shipsThere),
]);

console.log(toMermaid(checkout, { direction: "LR" }));
```

Paste the output into a ` ```mermaid ` block and GitHub draws it.

| To... | Use |
| --- | --- |
| give a box a readable name | `named("label", fn)` (otherwise the function's name, or `rule #1`) |
| draw left to right | `{ direction: "LR" }` |
| show dotted "fail" edges on rule pipelines | `{ failEdges: true }` |
| also badge `withDebug`, `withTap` and `mapError` on the wrapped rule's label (timeouts, retries and caches are always badged) | `{ verbose: true }` |
| allow longer labels (default 40 characters) | `{ maxLabelLength: 60 }` |
| get JSON for your own tooling | `toGraph(fn)`, from `ts-rules-composer` |

**Keep it honest with a test.** Snapshot the diagram, and a pull request that changes the policy also changes
the picture, right there in the diff:

```ts
expect(toMermaid(creditPolicy, { maxLabelLength: 60 })).toMatchSnapshot();
```

### A real policy, as a diagram

A credit policy with six checks, two of them paid services. Read it top to bottom: the checks run in the
numbered order, each one lands on a label, and the strongest label wins.

```mermaid
flowchart TD
  input([input])
  subgraph root_sg["combine: strongest wins, in order, stops at declined"]
  root_in(("fork"))
  root_decisions_0_rule_steps_0["applicant is an adult"]
  root_decisions_0_rule_steps_1["country is supported"]
  root_decisions_0_passed(["approved"])
  root_decisions_0_failed(["declined"])
  root_decisions_1_rule["applicant is not sanctioned"]
  root_decisions_1_passed(["approved"])
  root_decisions_1_failed(["declined"])
  root_decisions_2{"debt to income above 50#37;"}
  root_decisions_2_ifTrue(["declined"])
  root_decisions_2_ifFalse{"debt to income above 35#37;"}
  root_decisions_2_ifFalse_ifTrue(["review"])
  root_decisions_2_ifFalse_ifFalse(["approved"])
  root_decisions_3{"employment"}
  root_decisions_3_cases_0(["approved"])
  root_decisions_3_cases_1(["review"])
  root_decisions_3_cases_2(["declined"])
  root_decisions_3_default(["review"])
  root_decisions_4{"new account asking over 20k"}
  root_decisions_4_ifTrue(["review"])
  root_decisions_4_ifFalse(["approved"])
  subgraph root_decisions_5_sg["combine: strongest wins, parallel"]
  root_decisions_5_in(("fork"))
  root_decisions_5_decisions_0["credit bureau score"]
  root_decisions_5_decisions_1["fraud risk"]
  root_decisions_5_out(("merge"))
  end
  root_out(("merge"))
  end
  outcome(["declined / review / approved"])
  input --> root_in
  root_in -->|"1"| root_decisions_0_rule_steps_0
  root_decisions_0_rule_steps_0 --> root_decisions_0_rule_steps_1
  root_decisions_0_rule_steps_1 -->|"pass"| root_decisions_0_passed
  root_decisions_0_rule_steps_0 -.->|"fail"| root_decisions_0_failed
  root_decisions_0_rule_steps_1 -.->|"fail"| root_decisions_0_failed
  root_decisions_0_passed --> root_out
  root_decisions_0_failed --> root_out
  root_in -->|"2"| root_decisions_1_rule
  root_decisions_1_rule -->|"pass"| root_decisions_1_passed
  root_decisions_1_rule -.->|"fail"| root_decisions_1_failed
  root_decisions_1_passed --> root_out
  root_decisions_1_failed --> root_out
  root_in -->|"3"| root_decisions_2
  root_decisions_2 -->|"yes"| root_decisions_2_ifTrue
  root_decisions_2 -->|"no"| root_decisions_2_ifFalse
  root_decisions_2_ifFalse -->|"yes"| root_decisions_2_ifFalse_ifTrue
  root_decisions_2_ifFalse -->|"no"| root_decisions_2_ifFalse_ifFalse
  root_decisions_2_ifTrue --> root_out
  root_decisions_2_ifFalse_ifTrue --> root_out
  root_decisions_2_ifFalse_ifFalse --> root_out
  root_in -->|"4"| root_decisions_3
  root_decisions_3 -->|"employed"| root_decisions_3_cases_0
  root_decisions_3 -->|"self_employed"| root_decisions_3_cases_1
  root_decisions_3 -->|"unemployed"| root_decisions_3_cases_2
  root_decisions_3 -->|"default"| root_decisions_3_default
  root_decisions_3_cases_0 --> root_out
  root_decisions_3_cases_1 --> root_out
  root_decisions_3_cases_2 --> root_out
  root_decisions_3_default --> root_out
  root_in -->|"5"| root_decisions_4
  root_decisions_4 -->|"yes"| root_decisions_4_ifTrue
  root_decisions_4 -->|"no"| root_decisions_4_ifFalse
  root_decisions_4_ifTrue --> root_out
  root_decisions_4_ifFalse --> root_out
  root_in -->|"6"| root_decisions_5_in
  root_decisions_5_in --> root_decisions_5_decisions_0
  root_decisions_5_decisions_0 --> root_decisions_5_out
  root_decisions_5_in --> root_decisions_5_decisions_1
  root_decisions_5_decisions_1 --> root_decisions_5_out
  root_decisions_5_out --> root_out
  root_out --> outcome
```

What the diagram shows, and the code guarantees:

- An applicant who fails eligibility is declined at step 1, so the paid checks never run.
- The credit bureau and fraud checks run in parallel (`combineAll`), because neither depends on the other.
- If the sanctions service is down, step 2 gives `review`, not `declined`.

The full code behind it, about a hundred lines, is in
[`src/test/helpers/credit-policy.ts`](./src/test/helpers/credit-policy.ts), where the test suite runs it with
its paid services mocked. <!-- TODO: link the Mintlify walkthrough of this policy once it exists -->

If every check must run even after a `"declined"` (for an audit trail, say), pass
`{ resolver: credit.resolvers.runEveryCheck }` to `combine`. The strongest outcome still wins.

## Running it in production

**Context** is an optional second argument for things a check needs that aren't part of the input: the
current user, the time, feature flags. By default, combinators pass the same context object to every rule
they run (pass `{ cloneContext: true }` to `pipeRules` or `every` to copy it once per call, so rules can't change the caller's object). Use
`withLazyContext` when the context should be loaded from the input on each call.

```ts
type Coupon = { code: string; expiresAt: Date };
type Clock = { now: Date };

const notExpired: Rule<Coupon, string, Clock> = (coupon, clock) =>
  coupon.expiresAt > (clock?.now ?? new Date())
    ? pass()
    : fail(`Coupon ${coupon.code} has expired`);

await notExpired(coupon, { now: new Date("2026-01-01") });
```

Wrappers take a rule and return a rule, so they slot in anywhere:

| Concern | Use | Watch out for |
| --- | --- | --- |
| slow checks | `withTimeout(rule, ms, error)` | the slow call isn't cancelled, only ignored. Decisions have no timeout, so wrap the rule first |
| flaky services | `withRetry(rule, { attempts, delayMs, retryOn })` | the default `retryOn` is `"both"`, which retries real "no"s too. The default final error is `"MAX_RETRIES_EXCEEDED"` |
| repeated lookups | `withMemoize(rule, (input, context) => key, { ttl, maxSize })` | put everything the answer depends on in the key, including the user. Outages aren't cached |
| a backup check | `withFallback(main, backup, { onlyFallbackOn })` | runs the backup on any failure unless you filter |
| context loaded per call | `withLazyContext(loadContext, rule)` | the loader runs on every call |
| nicer error payloads | `mapError(rule, fn)`, or `{ errorTransform }` on a combinator | see the warning [above](#an-outage-is-not-a-no) |
| logging and timing | `withDebug(rule, { onEnd: (input, result, ctx, meta) => log(meta?.duration) })`, `withTap(effect)(rule)`, `tap(effect)` | `withDebug` reports only through its callbacks (a bare name logs nothing), and errors they throw propagate |

## Which tool do I reach for?

| I want to... | Use |
| --- | --- |
| check one thing | a `Rule` returning `pass()` / `fail(error)` |
| run checks in order and stop at the first failure | `pipeRules` (or `composeRules`, right to left) |
| report every problem at once | `every` |
| pass if any one check passes | `oneOf` |
| run a check only sometimes | `when`, `unless`, `ifElse` |
| pick a check by a field's value | `match` |
| flip a check | `not` |
| check one field of a bigger object | `validateField` |
| answer with my own labels, not pass/fail | `defineOutcomes`, then its `ifElse`, `match`, `combine` |
| use an existing rule inside a decision | `toolkit.mapOutcome` |
| merge decisions all at once | `toolkit.combineAll` |
| survive slow or flaky services | `withTimeout`, `withRetry`, `withFallback` |
| cache an expensive check | `withMemoize` |
| change the error shape | `mapError` |
| hand a dependency to a rule factory | `inject` |
| explain the logic to a person | `named` + `toMermaid` (from `ts-rules-composer/mermaid`) |

Every function, option and type is in the **[full API guide](https://docs.example.com)**. <!-- TODO: replace with the real Mintlify docs URL -->

Longer, runnable examples live in [`examples/`](./examples): KYC onboarding, insurance claims, content
moderation, prescriptions, model deployment, financial transactions and user registration.

## When not to use it

- **Checking the shape of incoming data.** "Is this a string, is that a positive number" is a job for a schema
  library. Use this one for the business rules that run after the shape is known to be right.
- **Rules that non-developers edit at runtime.** Rules here are TypeScript code shipped with your app. If
  business users need to change them from a UI without a deploy, you want a rules engine that stores rules
  as data.
- **One or two `if`s.** If the logic fits on a screen and rarely changes, plain code is simpler. This library
  pays off when the rules grow, change often or need explaining.
- **Very hot paths.** Combined rules and decisions always return a promise, even when every check is
  synchronous. That's fine for request handling, but measure before using them in a tight loop over millions
  of items.

## More

- Upgrading from 1.x? See [MIGRATING.md](./MIGRATING.md).
- Want to help? See [CONTRIBUTING](./.github/CONTRIBUTING.md).
- License: [MIT](./LICENSE).
