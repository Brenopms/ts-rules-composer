# TS Rules Composer

[![npm version](https://img.shields.io/npm/v/ts-rules-composer)](https://npmjs.com/package/ts-rules-composer)
[![bundle size](https://img.shields.io/bundlephobia/minzip/ts-rules-composer)](https://bundlephobia.com/package/ts-rules-composer)
[![license](https://img.shields.io/npm/l/ts-rules-composer)](LICENSE)

Type-safe business rules and decisions for TypeScript. Write each check as a plain function, compose them into pipelines, and draw the result as a diagram straight from the code. No dependencies.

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

<sub>Drawn by `toMermaid` from the decision in [Quick start: decisions](#quick-start-decisions), without running it.</sub>

- **Rules** answer yes or no. Combine them with `pipeRules`, `every`, `match`, `when` and friends, sync or async, with input, context and error types inferred end to end.
- **Decisions** pick one outcome from a set you declare, such as `declined`, `review` or `approved`, and merge outcomes by precedence.
- **Diagrams** come from the code you ship, so they never go stale.
- **Outages aren't answers.** A check that throws or times out fails closed and keeps the error as `caughtCause`, so a decision sends it to `onError` (say, `review`) instead of reading it as a "no".
- **Resilience built in:** retries, timeouts, memoization and fallbacks.

## Why

Schema validators answer "is this data shaped correctly?". Business rules ask more: does this user have permission, is this order within their limit, did the fraud service say yes before the timeout? Some questions have more than two answers: approve, send to review, or decline. These checks need shared context, async calls, branching, retries and timeouts.

`ts-rules-composer` treats each check as a small function and gives you combinators to wire them together. It complements schema validators such as `zod`; it does not replace them.

## Contents

- [Install](#install)
- [Quick start: rules](#quick-start-rules)
- [Quick start: decisions](#quick-start-decisions)
- [Concepts](#concepts)
- Guides: [Decisions](#decisions) · [Diagrams](#diagrams) · [Errors and outages](#errors-and-outages) · [Guardrails and policy checks](#guardrails-and-policy-checks) · [Context cloning](#context-cloning)
- [Examples](#examples)
- [API reference](#api-reference)
- [Comparison to other libraries](#comparison-to-other-libraries)
- [Upgrading from 1.x](#upgrading-from-1x)

## Install

```bash
npm install ts-rules-composer
# or
yarn add ts-rules-composer
# or
pnpm add ts-rules-composer
```

Requires Node.js 22 or later, or a modern browser.

## Quick start: rules

```typescript
import { fail, match, named, pass, pipeRules } from "ts-rules-composer";

type Order = { items: number; total: number; payment: "card" | "paypal" };
type Ctx = { limit: number };

// A rule is a function: (input, context?) => pass() | fail(error)
const hasItems = (order: Order) =>
  order.items > 0 ? pass() : fail("Cart is empty");

const withinLimit = (order: Order, ctx?: Ctx) =>
  order.total <= (ctx?.limit ?? 1000) ? pass() : fail("Over the spending limit");

const validateCard = (order: Order) =>
  order.total > 0 ? pass() : fail("Invalid amount");
const validatePaypal = (_order: Order) => pass();

// Combinators wire rules together; context reaches every rule
const validateCheckout = pipeRules<Order, string, Ctx>([
  hasItems,
  withinLimit,
  match(named("payment", (order: Order) => order.payment), {
    card: validateCard,
    paypal: validatePaypal,
  }),
]);

await validateCheckout({ items: 2, total: 40, payment: "card" }, { limit: 500 });
// → { outcome: "passed" }

await validateCheckout({ items: 0, total: 40, payment: "card" });
// → { outcome: "failed", error: "Cart is empty" }

await validateCheckout({ items: 1, total: 900, payment: "paypal" }, { limit: 500 });
// → { outcome: "failed", error: "Over the spending limit" }
```

`pipeRules` runs rules in order and stops at the first failure. See [Concepts](#concepts) for the model and the [API reference](#api-reference) for every combinator.

The same pipeline, drawn without running it:

```ts
import { toMermaid } from "ts-rules-composer/mermaid";

console.log(toMermaid(validateCheckout));
```

```mermaid
flowchart TD
  input([input])
  root_steps_0["hasItems"]
  root_steps_1["withinLimit"]
  root_steps_2{"payment"}
  root_steps_2_cases_0["validateCard"]
  root_steps_2_cases_1["validatePaypal"]
  passed([passed])
  input --> root_steps_0
  root_steps_2 -->|"card"| root_steps_2_cases_0
  root_steps_2 -->|"paypal"| root_steps_2_cases_1
  root_steps_0 --> root_steps_1
  root_steps_1 --> root_steps_2
  root_steps_2_cases_0 --> passed
  root_steps_2_cases_1 --> passed
```

Diagrams show the names the engine can find, which is why the `match` accessor above uses `named("payment", ...)`. Unnamed functions print as `rule #1`. See [Diagrams](#diagrams) for options and naming tips.

## Quick start: decisions

A decision returns one of the outcomes you declare. Declaration order is precedence: `declined` outranks `review`, which outranks `approved`.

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

`toMermaid(decideLoan)` draws the diagram at the top of this page. The [Decisions](#decisions) guide builds a full credit policy with rules, parallel checks and external services.

## Concepts

**Rule.** A function that checks one thing and returns `pass()` or `fail(error)`, sync or async:

```ts
type Rule<TInput, TError = string, TContext = unknown> =
  (input: TInput, context?: TContext) => Promise<RuleResult<TError>> | RuleResult<TError>;

type RuleResult<TError = string> =
  | { outcome: "passed" }
  | { outcome: "failed"; error: TError };
```

`every` and `oneOf` collect errors, so their error type is `TError[]`. The other combinators keep a single `TError`.

**Decision.** A function that returns `{ outcome }`, one label from a set declared with `defineOutcomes`. Every rule is a decision with the outcomes `"passed"` and `"failed"`. See [Decisions](#decisions).

**Context.** An optional second argument for services, configuration or the current user. Combinators pass it to every child, so a rule deep in a pipeline gets it too.

```ts
type Ctx = { limit: number };

const withinLimit = (order: Order, ctx?: Ctx) =>
  order.total <= (ctx?.limit ?? 1000) ? pass() : fail("Over the spending limit");
```

**Caught failure.** When a rule throws, rejects or times out, the library returns a failed result that carries the caught value as `caughtCause`. It is an outage, not a business "no", and the combinators keep the two apart. See [Errors and outages](#errors-and-outages).

## Decisions

A rule answers yes or no: `passed` or `failed`. A **decision** picks one outcome from a set you declare, such as `declined`, `review` or `approved`. It is still a plain function, `(input, context?) => { outcome }`, sync or async.

### Declare the outcomes

```ts
import { defineOutcomes, type OutcomeOf } from "ts-rules-composer";

const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});
type CreditOutcome = OutcomeOf<typeof credit>; // "declined" | "review" | "approved"
```

**Declaration order is precedence:** an earlier outcome outranks every later one. `onError` is the outcome any failure while deciding resolves to (see [When something goes wrong](#when-something-goes-wrong)). `defineOutcomes` returns a frozen toolkit bound to this set:

| Member | What it does |
|---|---|
| `outcome(label)` | Builds a typed result for a decision you write yourself, like `pass()` / `fail()` for rules. |
| `ifElse(predicate, whenTrue, whenFalse)` | Picks a branch from a yes/no question. |
| `match(accessor, cases, defaultCase)` | Picks a branch by key. The default is required. |
| `combine(decisions, { resolver? })` | Runs decisions one at a time, in order, and merges their outcomes. Stops early (see [Precedence](#precedence-and-early-stop)). |
| `combineAll(decisions, { resolver? })` | Runs every decision at once and merges their outcomes. |
| `mapOutcome(rule, { failed, passed? })` | Turns a rule into a decision of this toolkit. |
| `resolvers` | `strongestWins` (the default) and `runEveryCheck`, for the `resolver` option. |
| `outcomes`, `onError` | The declared set, in order, and its `onError`. |

A branch or case is either a declared outcome as a bare string (`"review"`), which ends the path there, or another decision. Labels are typo-checked against `CreditOutcome`. Each builder checks its arguments when you call it and throws a `TypeError` for bad configuration, never later while running.

### Build a policy

A credit policy built from rules, branches and three external services: a sanctions lookup, then a credit bureau and a fraud service checked in parallel (`sanctionsService`, `creditBureau` and `fraudService` are assumed; the policy is tested as written in `src/test/helpers/credit-policy.ts`):

```ts
const SUPPORTED_COUNTRIES = ["US", "GB", "DE"];

const isAdult: Rule<CreditApplication> = named(
  "applicant is an adult",
  (app) => (app.age >= 18 ? pass() : fail("Applicant must be an adult")),
);

const isSupportedCountry: Rule<CreditApplication> = named(
  "country is supported",
  (app) =>
    SUPPORTED_COUNTRIES.includes(app.country)
      ? pass()
      : fail(`Unsupported country: ${app.country}`),
);

const isNotSanctioned: Rule<CreditApplication> = named(
  "applicant is not sanctioned",
  async (app) =>
    (await sanctionsService.isListed(app.applicantId))
      ? fail("Applicant is on a sanctions list")
      : pass(),
);

// A failed eligibility check declines. A check that throws is an outage,
// not a "no": it gives onError ("review").
const eligibility = credit.mapOutcome(
  pipeRules([isAdult, isSupportedCountry]),
  { failed: "declined" },
);

// This check declines a listed applicant and gives "review" for a
// sanctions-service outage.
const sanctions = credit.mapOutcome(isNotSanctioned, { failed: "declined" });

const debtToIncome = (app: CreditApplication) =>
  app.monthlyDebt / app.monthlyIncome;

const debtToIncomeAbove = (percent: number) =>
  named(
    `debt to income above ${percent}%`,
    (app: CreditApplication) => debtToIncome(app) > percent / 100,
  );

const affordability = credit.ifElse(
  debtToIncomeAbove(50),
  "declined",
  credit.ifElse(debtToIncomeAbove(35), "review", "approved"),
);

const employment = credit.match(
  named("employment", (app: CreditApplication) => app.employment),
  { employed: "approved", self_employed: "review", unemployed: "declined" },
  "review",
);

const bureauScore: Decision<CreditApplication, CreditOutcome> = named(
  "credit bureau score",
  async (app) => {
    const score = await creditBureau.score(app.applicantId);
    if (score >= 700) {
      return credit.outcome("approved");
    }
    if (score >= 600) {
      return credit.outcome("review");
    }
    return credit.outcome("declined");
  },
);

const fraudRisk: Decision<CreditApplication, CreditOutcome> = named(
  "fraud risk",
  async (app) => {
    const risk = await fraudService.riskScore(app);
    if (risk > 0.7) {
      return credit.outcome("declined");
    }
    if (risk > 0.3) {
      return credit.outcome("review");
    }
    return credit.outcome("approved");
  },
);

// A new account asking for a lot gets at least a review.
const newAccountLargeLoan = credit.ifElse(
  named(
    "new account asking over 20k",
    (app: CreditApplication) =>
      app.accountAgeDays < 90 && app.requestedAmount > 20_000,
  ),
  "review",
  "approved",
);

// Independent paid checks run in parallel.
const externalChecks = credit.combineAll([bureauScore, fraudRisk]);

// Sequential: the strongest outcome wins and the run stops at "declined", so
// an ineligible applicant never reaches the paid checks.
const creditPolicy = credit.combine([
  eligibility,
  sanctions,
  affordability,
  employment,
  newAccountLargeLoan,
  externalChecks,
]);
```

```ts
await creditPolicy(applicant); // { outcome: "approved" }
await creditPolicy({ ...applicant, employment: "self_employed" }); // { outcome: "review" }
await creditPolicy({ ...applicant, age: 16 }); // { outcome: "declined" }, no service called
```

### Precedence and early stop

- **`combine`** starts from the first decision's outcome and merges each next one with the resolver. The default resolver, `strongestWins`, keeps the outcome declared first, and the first declared outcome is final: once the policy above reaches `declined`, nothing after it runs, so an ineligible applicant never reaches the paid checks.
- **`combineAll`** starts every decision at once, waits for all of them, and merges in declaration order (not the order they finished in). Nothing stops early.
- **`resolvers.runEveryCheck`** merges like `strongestWins` but is never final, so a `combine` runs every decision in order, for example for an audit trail:

  ```ts
  const audited = credit.combine([affordability, employment], {
    resolver: credit.resolvers.runEveryCheck,
  });
  ```

- For any other merge, pass your own `Resolver`: `combine(current, next)` returns a declared outcome and `isFinal(current)` says when to stop. Both are synchronous. `combineAll` reads only `combine`.

Decisions have no timeouts: one that never settles keeps its `combine` pending. Put any time limit inside the decision itself (`withTimeout` is for rules).

### When something goes wrong

A decision built by a toolkit method never throws or rejects. Inside one, a predicate or accessor that throws, a child decision that fails or returns a label outside the set, a resolver that throws: each gives `onError`. A decision you write yourself is a plain function: called directly, it throws if your code throws; called by a toolkit combinator, its failure becomes `onError`. Override it for one combinator with `{ onError }`, and observe every such failure with `onErrorCaught`:

```ts
const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
  onErrorCaught: (error) => logger.warn("credit decision failed", error),
});

// A broken employment lookup declines instead of sending the case to review.
const strictEmployment = credit.match(byEmployment, cases, "review", {
  onError: "declined",
});
```

An outage is not a "no". In `mapOutcome`, a business failure built with `fail()` gives `mapping.failed`, but a failure the library caught (a rule that threw or timed out, which carries a `caughtCause`) gives `onError` and calls `onErrorCaught` with the cause. In the policy above, a sanctions-service outage makes the sanctions check `review`, while a listed applicant makes it `declined`. The policy then merges that with the other checks, so an outage plus debt above 50% still ends `declined`. See [Caught failures](./MIGRATING.md#caught-failures-outages-stay-unknown).

### Rules inside decisions

A rule returns `passed` or `failed`, so there are two ways to use one in a decision:

- **`mapOutcome`**, as in the policy above. `passed` defaults to the last declared outcome (`approved`), so it usually needs only `failed`.
- **A toolkit that declares both `"passed"` and `"failed"`** (other labels allowed) takes rules directly as children:

  ```ts
  const documents = defineOutcomes(["failed", "passed"], { onError: "failed" });

  const documentsComplete = documents.combine([hasPayslip, hasIdDocument]);
  const paperwork = credit.mapOutcome(documentsComplete, { failed: "review" });
  ```

### See a decision as a diagram

`toMermaid` draws a decision without running it, with its outcomes as end nodes:

```ts
import { toMermaid } from "ts-rules-composer/mermaid";

console.log(toMermaid(creditPolicy, { maxLabelLength: 60 }));
```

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

- Each outcome is a rounded end node where its path stops. There are no `passed` / `failed` terminals.
- `combine` is a box with a fork and a `merge`. Its title says how outcomes merge and where the run stops, and the fork's edges are numbered in run order. `combineAll` says `parallel` and has no numbers. (The default `maxLabelLength` of 40 would cut this title, hence 60.)
- `mapOutcome` draws the rule, then `pass` / `fail` edges to the mapped outcomes.
- Inside a `combine`, every exit of every child feeds its merge, whether it ends at an outcome or not. At the top level, an exit with no known outcome (the outer merge, or a decision you wrote yourself) goes to one end node listing the declared set.
- `onError` is not drawn, since almost any step can reach it, and `failEdges` has no effect on these diagrams.
- A decision you wrote yourself, a `named` decision, and a decision from another toolkit under `mapOutcome` each draw as one box by default. A hand-written decision on its own draws as a rule diagram, because nothing about its structure is recorded.

## Diagrams

`toGraph` and `toMermaid` describe a pipeline without running it, so you can draw the rules you actually ship. Neither calls your rules, predicates or accessors. Decisions render with their outcomes as end nodes; see [See a decision as a diagram](#see-a-decision-as-a-diagram).

```ts
import { every, mapError, match, named, pipeRules, toGraph, withMemoize } from "ts-rules-composer";
import { toMermaid } from "ts-rules-composer/mermaid";

const pipeline = pipeRules<User, string>([
  validateUsernameFormat,
  withMemoize(checkUsernameAvailability, (user) => user.username, { ttl: 60000 }),
  mapError(
    every([validatePasswordStrength, validateEmailFormat, checkEmailUnique]),
    (errors) => errors.join(", "),
  ),
  match<User, string>(
    named("role", (user: User) => user.role),
    { admin: validateAdminPrivileges, user: validateStandardUser },
    "Unknown role",
  ),
]);

const graph = toGraph(pipeline); // JSON-serializable: { version: 2, root: { kind: "sequence", ... } }
const text = toMermaid(pipeline); // Mermaid flowchart source
```

Paste the output into [mermaid.live](https://mermaid.live), a Markdown file on GitHub, or any Mermaid renderer. This is the output for a user registration pipeline (a fork of three checks that must all pass, a `match` on role, and a memoized lookup):

```mermaid
flowchart TD
  input([input])
  root_steps_0["validateUsernameFormat"]
  root_steps_1_rule["checkUsernameAvailability #9889; cached"]
  subgraph root_steps_2_rule_sg["all must pass"]
  root_steps_2_rule_in(("fork"))
  root_steps_2_rule_rules_0["validatePasswordStrength"]
  root_steps_2_rule_rules_1["validateEmailFormat"]
  root_steps_2_rule_rules_2["checkEmailUnique"]
  root_steps_2_rule_out(("join"))
  end
  root_steps_3{"role"}
  root_steps_3_cases_0["validateAdminPrivileges"]
  root_steps_3_cases_1["validateStandardUser"]
  passed([passed])
  input --> root_steps_0
  root_steps_2_rule_in --> root_steps_2_rule_rules_0
  root_steps_2_rule_rules_0 --> root_steps_2_rule_out
  root_steps_2_rule_in --> root_steps_2_rule_rules_1
  root_steps_2_rule_rules_1 --> root_steps_2_rule_out
  root_steps_2_rule_in --> root_steps_2_rule_rules_2
  root_steps_2_rule_rules_2 --> root_steps_2_rule_out
  root_steps_3 -->|"admin"| root_steps_3_cases_0
  root_steps_3 -->|"user"| root_steps_3_cases_1
  root_steps_0 --> root_steps_1_rule
  root_steps_1_rule --> root_steps_2_rule_in
  root_steps_2_rule_out --> root_steps_3
  root_steps_3_cases_0 --> passed
  root_steps_3_cases_1 --> passed
```

`toMermaid` lives in `ts-rules-composer/mermaid`, so the main entry point stays small. `toGraph` and `named` come from the main entry point.

### Options

```ts
toMermaid(pipeline, { direction: "LR", verbose: true, failEdges: true, maxLabelLength: 60 });
```

| Option           | Default | Effect                                                                                                      |
| ---------------- | ------- | ----------------------------------------------------------------------------------------------------------- |
| `direction`      | `"TD"`  | `"TD"` (top down) or `"LR"` (left to right).                                                                |
| `failEdges`      | `false` | Draw dotted edges from every step that can fail to a `failed` terminal. Off by default: they bury the happy path. No effect on diagrams of toolkit-built decisions. |
| `verbose`        | `false` | Also show `withDebug`, `withTap`, `mapError` and `withLazyContext` (a group title when the wrapped rule is composite). |
| `maxLabelLength` | `40`    | Longest label text, cut with `…` (minimum 2). Badges are never cut.                                          |

`withTimeout`, `withRetry` and `withMemoize` always show as badges on the wrapped rule: `⏱ 500ms`, `↻ 3x`, `⚡ cached`.

### Naming things

A diagram can only show names the engine can find. Name your rules, predicates, accessors and selectors, or they print as `rule #1`, `rule #2` and so on.

- Declared functions and `const` arrow functions keep their name (`const validateAmount = ...`).
- Use `named("amount > 1000", (tx) => tx.amount > 1000)` for anything anonymous. It also collapses a sub-pipeline into a single box. It does not change behavior.
- An anonymous function passed through a decorator loses the `const` name: `const x = withMemoize(async () => ...)` prints `rule #n`. Name the inner function, as in `withMemoize(named("checkFraudRisk", async () => ...), ...)`.
- A plain function you write yourself is drawn as one leaf, even if it calls other rules inside. Only this package's combinators are described structurally.

## Errors and outages

### Safe and unsafe mode

Compositions run in **`safe`** mode by default: inside `pipeRules`, `composeRules`, `every` or `oneOf`, a rule, predicate or accessor that throws or rejects, or returns something that isn't a result, gives a failed result instead of an exception. A rule you call on its own isn't protected: wrap it with `withSafeError`. Choose the mode per composition:

```ts
pipeRules(rules, {
  errorHandlingMode: "safe", // the default
  errorTransform: (e) => ({ code: 500, message: String(e) }), // the thrown value → your error type
});

pipeRules(hotPathRules, { errorHandlingMode: "unsafe" }); // exceptions propagate
```

- **`safe`** keeps the thrown value as `caughtCause` on the failed result. `errorTransform` builds its `error`.
- **`unsafe`** lets exceptions propagate, for hot paths where the caller handles them. `errorTransform` has no effect there, so passing both is a compile error. Don't use it for policy checks: see [Guardrails](#guardrails-and-policy-checks).

To set the mode on a single rule, wrap it with `getNormalizedRule(rule, options)`, or with `withSafeError(rule, errorTransform?)` for safe mode. A composition's setting overrides its rules' settings:

| Composition mode | Rule mode     | Effective behavior         |
| ---------------- | ------------- | -------------------------- |
| `safe`           | Any           | All rules run in safe mode |
| `unsafe`         | Not specified | Rule's native behavior     |
| `unsafe`         | `safe`        | Rule runs in safe mode     |
| `unsafe`         | `unsafe`      | Rule runs in unsafe mode   |

### Outages versus business failures

`fail("Insufficient funds")` is a business answer. A rule that threw, rejected or timed out is an outage: nobody knows the answer. Its failed result carries `caughtCause`, and the combinators treat it as unknown:

- `not` returns it unchanged instead of inverting it into a pass.
- `withRetry` counts it as `"thrown"`, so `retryOn: "thrown"` retries outages but never a `fail(...)`.
- `withMemoize` doesn't cache it.
- A decision's `mapOutcome` sends it to `onError` instead of the `failed` mapping.

To tell them apart yourself, check `"caughtCause" in result`. [MIGRATING.md](./MIGRATING.md#caught-failures-outages-stay-unknown) has the full table, combinator by combinator.

## Guardrails and policy checks

When a rule decides whether something is allowed (a permission check, a safety policy, an LLM or fraud judge), a wrong "pass" costs more than a wrong "fail". These defaults and habits keep the failure side safe.

- **Fail closed on errors.** In the default `safe` mode a thrown exception becomes a failed result, so a crashing check never passes. Do not use `errorHandlingMode: "unsafe"` on policy rules unless the caller handles exceptions. See [Safe and unsafe mode](#safe-and-unsafe-mode).
- **Never retry a decision.** `withRetry` retries failed results by default, so a "no" can be retried into a "yes". For policy checks use `retryOn: "thrown"`, which retries exceptions and caught failures (outages), never a business `fail(...)`. A caught failure isn't always transient (a bug or a malformed result is caught too), so filter by cause with `shouldRetry`. See [`withRetry`](#withretryrule-options).
- **Keep the reason when retries run out.** `onExhausted: "last-error"` returns the final error instead of `"MAX_RETRIES_EXCEEDED"`.
- **Key caches by identity.** `withMemoize` shares entries between callers with the same key, so include everything the verdict depends on (user, tenant, input id), build keys with `JSON.stringify([...])` rather than joining strings, and key by context when the result depends on who is asking. See [`withMemoize`](#withmemoizerule-keyfn-options).
- **Time out as a failure.** `withTimeout` returns your `timeoutError` as a failed result, so a slow dependency blocks the action instead of letting it through. It is a caught failure, so a decision toolkit routes it to `onError` rather than reading it as a "no".
- **Test the failure paths.** Assert that thrown errors, timeouts and exhausted retries all produce `outcome: "failed"`.

## Context cloning

Combinators pass the same context object to every child. To give a composition its own copy, set `cloneContext`:

```ts
pipeRules(rules, { cloneContext: true, cloneStrategy: "structured" });
```

The context is cloned once per call of the composed rule. That clone is shared by all its children, so a change made by one child is visible to the others, and the caller's context is left unchanged. With `"shallow"`, nested objects are still shared with the caller.

| `cloneStrategy`    | Speed   | Depth   | Special types* | Circular refs |
| ------------------ | ------- | ------- | -------------- | ------------- |
| `"json"` (default) | Fast    | Deep    | ❌ No          | ❌ No         |
| `"shallow"`        | Fastest | Shallow | ❌ No          | ✅ Yes        |
| `"structured"`     | Slow    | Deep    | ✅ Yes         | ✅ Yes        |

*Date, Map, Set, RegExp and so on. `"structured"` uses `structuredClone` and falls back to the JSON clone where it isn't available.

## Examples

Complete, type-checked examples (they are compiled by `npm run typecheck`).

Rules:

- [User registration](./examples/user-registration.example.ts): `pipeRules`, `every`, `mapError`, `withMemoize`
- [Financial transaction](./examples/financial-transaction.example.ts): `match`, `when`, `withRetry`, `withTimeout`, `withMemoize`
- [Model deployment](./examples/model-deployment.example.ts): `pipeRules`, `inject`, `withMemoize`

Decisions:

- [Content moderation](./examples/content-moderation.example.ts): remove, review or allow; parallel classifiers with `combineAll`
- [Insurance claim](./examples/insurance-claim.example.ts): deny, investigate or pay; a paperwork toolkit of rules inside a claims decision
- [KYC onboarding](./examples/kyc-onboarding.example.ts): rejected, manual review or verified; checks mapped with `mapOutcome`
- [Prescription dispensing](./examples/prescription-dispensing.example.ts): refuse, pharmacist review or dispense; rules with `withRetry`, `withTimeout` and `withLazyContext` inside a decision

## API reference

Every function below comes from `ts-rules-composer`, except `toMermaid`, which comes from `ts-rules-composer/mermaid`. An `options` argument accepts `errorHandlingMode` and `errorTransform` ([Errors and outages](#errors-and-outages)), except on `withRetry` and `withDebug`, which take their own options; `pipeRules`, `composeRules` and `every` also accept `cloneContext` and `cloneStrategy` ([Context cloning](#context-cloning)).

### Results

| Function | What it does |
| --- | --- |
| `pass()` | A passing result: `{ outcome: "passed" }`. |
| `fail(error)` | A failing result: `{ outcome: "failed", error }`. |

### Compose

| Function | What it does |
| --- | --- |
| `pipeRules(rules, options?)` | Runs rules in order and stops at the first failure. |
| `composeRules(rules, options?)` | Like `pipeRules`, right to left. |
| `every(rules, options?)` | Runs all rules at once; fails with every error (`TError[]`). |
| `oneOf(rules, options?)` | Passes if any rule passes; otherwise fails with every error (`TError[]`). |
| `pipe(value, ...fns)` | Plain function piping: `pipe(5, double, addThree)`. Typed up to 10 functions. |

### Control flow

| Function | What it does |
| --- | --- |
| `when(predicate, rule, options?)` | Runs `rule` only when `predicate` is true; passes otherwise. |
| `unless(predicate, rule, options?)` | Runs `rule` only when `predicate` is false. |
| `ifElse(predicate, ifRule, elseRule?, options?)` | Picks one of two rules. Without `elseRule`, the false branch passes. |
| `match(accessor, cases, defaultCase?, options?)` | Picks a rule by key: `match((o) => o.payment, { card: checkCard, paypal: checkPaypal })`. `defaultCase` is a rule or an error. |
| `not(rule, error, options?)` | Inverts a rule. A caught failure stays a failure. |
| `withFallback(mainRule, fallbackRule, options?)` | Runs `fallbackRule` when `mainRule` fails; `onlyFallbackOn(error)` narrows when. |

### Errors

| Function | What it does |
| --- | --- |
| `mapError(rule, transform)` | Maps the `error` of a failure; keeps `caughtCause`. |
| `withSafeError(rule, errorTransform?)` | Turns a throw or rejection into a caught failure. |
| `withSafePredicate(predicate, errorTransform?)` | The same for a predicate. |
| `getNormalizedRule(rule, options?)`, `getNormalizedRules(rules, options?)` | Apply `errorHandlingMode` / `errorTransform` to one rule or a list. |

### Resilience

| Function | What it does |
| --- | --- |
| `withMemoize(rule, keyFn, options?)` | Caches results by key. [Details](#withmemoizerule-keyfn-options). |
| `withTimeout(rule, ms, timeoutError, options?)` | Fails with `timeoutError` when the rule is too slow. [Details](#withtimeoutrule-ms-timeouterror-options). |
| `withRetry(rule, options)` | Retries failures and throws. [Details](#withretryrule-options). |
| `calculateDelay(strategy, attempt, initialDelayMs)` | The delay `withRetry` waits before an attempt: `"fixed"`, `"linear"`, `"exponential"` or your own function of `attempt`. |

#### `withMemoize(rule, keyFn, options?)`  

Caches rule results  

```typescript
const cachedCheck = withMemoize(
  dbUserLookup,
  user => user.id,
  { ttl: 30000, maxSize: 100 }
)
```

`keyFn` also receives the context. If the result depends on who is asking, key
by context too, or one caller can be served another caller's cached result.
Build the key unambiguously: `JSON.stringify([...])`, not values joined with a
separator, which can collide:

```typescript
const perUser = withMemoize(
  permissionRule,
  (input, context) => JSON.stringify([context?.userId, input.id])
)
```

Rejections and caught failures (outages) are evicted once they settle, so the
next call runs the rule again. Callers already waiting still get them. Passes
and business failures are cached.

#### `withTimeout(rule, ms, timeoutError, options?)`  

Adds execution timeout  

```typescript
const timeboundRule = withTimeout(
  apiCheck,
  3000,
  "Request timed out"
)
```

#### `withRetry(rule, options)`  

Automatic retries on failure  

```typescript
const resilientRule = withRetry(
  flakyServiceCheck,
  { attempts: 3, delayMs: 1000 }
)
```

By default both failed results and thrown exceptions are retried. A business
failure (`fail(...)`) is a decision, not a transient fault: for policy checks
and guardrails use `retryOn: "thrown"` so a "no" is never retried into a "yes".

```typescript
const policy = withRetry(judgeRule, { attempts: 3, retryOn: "thrown" })
```

`"thrown"` covers exceptions **and caught failures**: outages that a safe
wrapper, `withTimeout` or `withLazyContext` already turned into a failed result
carrying `caughtCause`. For those, `shouldRetry` receives the thrown value or
the `caughtCause`. A business failure is `"failed"`, and `shouldRetry` receives
its `error`.

When every attempt fails the rule returns `"MAX_RETRIES_EXCEEDED"`, which hides
why it failed. Pass `onExhausted: "last-error"` to return the final error
unchanged; the error type then stays `TError`. Either way, if the last attempt
was thrown or caught, the final failure keeps its `caughtCause`.

```typescript
const keepsReason = withRetry(flakyServiceCheck, {
  attempts: 3,
  onExhausted: "last-error"
})
```

### Context

| Function | What it does |
| --- | --- |
| `requireContextRule(error, rule, contextCheck?)` | Fails with `error` unless the context passes `contextCheck` (default: the context is defined); `rule` then gets a typed context. |
| `withLazyContext(loader, rule)` | Builds the context from the input (`loader(input)`) before running `rule`. A loader throw is a caught failure. |
| `hasContext(ctx)` | Type guard: `if (hasContext<AuthContext>(context)) { … }`. |
| `inject(dependency, ruleFactory)` | Builds a rule from a dependency: `inject(db, (db) => (id) => …)`. |
| `validateField(getter, rule, defaultValue?, options?)` | Runs `rule` on one field of the input: `validateField((u) => u.email, isEmail)`. |

### Instrumentation

| Function | What it does |
| --- | --- |
| `withDebug(rule, options)` | Calls `onStart`, `onEnd` and `onError` hooks around a rule; `options` can be just a name. |
| `tap(effect)` | A pipeline step that runs `effect(input, context)` and passes. An effect that throws is logged, not failed. |
| `withTap(effect, options?)` | Returns a wrapper: `withTap((input, result) => track(result))(rule)` runs `effect` after `rule` without changing its result. |

### Decision toolkit

| Function | What it does |
| --- | --- |
| `defineOutcomes(outcomes, { onError, onErrorCaught? })` | Declares the outcome set, in precedence order, and returns its toolkit: `outcome`, `ifElse`, `match`, `combine`, `combineAll`, `mapOutcome`, `resolvers`. See [Declare the outcomes](#declare-the-outcomes). |

### Diagram functions

| Function | What it does |
| --- | --- |
| `toMermaid(ruleOrDecision, options?)` | Mermaid flowchart source. From `ts-rules-composer/mermaid`. [Options](#options). |
| `toGraph(ruleOrDecision)` | The same structure as JSON (`version: 2`). |
| `named(name, fn)` | Names a rule, predicate, accessor or decision for diagrams. Doesn't change behavior. |

## Comparison to other libraries

| Library | Type | Async | Context-aware | Type inference | Notes |
| --- | --- | --- | --- | --- | --- |
| **`ts-rules-composer`** | Rules and decisions, functional | ✅ | ✅ | ✅ | Composes contextual rules and multi-outcome decisions; draws them |
| [`zod`](https://github.com/colinhacks/zod) | Schema validation | ✅ | ❌ | ✅ | Excellent for static object validation |
| [`io-ts`](https://github.com/gcanti/io-ts) | Runtime type validation | ✅ | ❌ | ✅ | Powerful but requires deep functional patterns |
| [`json-rules-engine`](https://github.com/CacheControl/json-rules-engine) | Declarative JSON rules | ✅ | ❌ | ❌ | Config-based rules, limited type safety |
| [`casl`](https://casl.js.org/) | Authorization DSL | ✅ | ✅ | ⚠️ Limited | Great for access control, not general validation |

Choose `ts-rules-composer` when your logic branches, calls services, needs retries or timeouts, has more than two possible answers, or should stay type-safe and testable as it grows. Validate the data's shape with a schema library first, then run the rules.

## Upgrading from 1.x

2.0 renames the result field `status` to `outcome`, keeps a caught error apart from a business failure (`caughtCause`), and moves `toGraph` JSON to `version: 2`. Rule diagrams are unchanged. See [MIGRATING.md](./MIGRATING.md) for the find-and-replace, the behaviour of each combinator and the test changes.

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feat/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feat/amazing-feature`)
5. Open a Pull Request

## License

MIT © Breno Magalhães  
**Like this project?** ⭐️ [Star it on GitHub](https://github.com/Brenopms/ts-rules-composer)
