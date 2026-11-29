# TS Rules Composer

[![npm version](https://img.shields.io/npm/v/ts-rules-composer)](https://npmjs.com/package/ts-rules-composer)
[![bundle size](https://img.shields.io/bundlephobia/minzip/ts-rules-composer)](https://bundlephobia.com/package/ts-rules-composer)
[![license](https://img.shields.io/npm/l/ts-rules-composer)](LICENSE)

A **dependency-free**, type-safe engine for composing business rules and policy checks into pipelines.

## Why

Schema validators answer "is this data shaped correctly?". Business rules ask more: does this user have permission, is this order within their limit, did the fraud service say yes before the timeout? Those checks need shared context, async calls, branching, retries and timeouts.

`ts-rules-composer` treats each check as a small function (a **rule**) and gives you combinators to wire rules together, with the input, context and error types inferred end to end. It complements schema validators such as `zod`; it does not replace them.

Because a pipeline is plain data, you can also [draw it](#diagrams): `toMermaid` turns the rules you actually ship into a flowchart, without running them. The diagram comes from the code, so it never goes stale.

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Features](#features)
- [Core concepts](#core-concepts)
- [Usage examples](#usage-examples)
- [Decisions](#decisions)
- [Diagrams](#diagrams)
- [Error handling](#error-handling-standardization)
- [Guardrails and policy checks](#guardrails-and-policy-checks)
- [Context cloning](#context-cloning-options)
- [Best practices](#best-practices)
- [Comparison to other libraries](#comparison-to-other-libraries)
- [API reference](#api-reference)
- [Cheat sheet](#cheat-sheet)
- [Migrating from 1.x](#migrating-from-1x)
- [Contributing](#contributing)

## Installation

```bash
npm install ts-rules-composer
# or
yarn add ts-rules-composer
# or
pnpm add ts-rules-composer
```

Requires Node.js 22 or later, or a modern browser.

## Quick start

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

`pipeRules` runs rules in order and stops at the first failure. See [Core concepts](#core-concepts) for the model and the [API reference](#api-reference) for every combinator.

### See it as a diagram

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

## Features

- **Composable**: build pipelines from combinators such as `when`, `unless`, `match`, `every` and `mapError`
- **Decisions**: pick one of several outcomes (approve, review, decline) with `defineOutcomes`, merged by precedence
- **Self-documenting**: `toMermaid` turns any pipeline into a flowchart that always matches the code, without running it
- **Zero dependencies**: small and tree-shakeable (`sideEffects: false`)
- **TypeScript first**: inference for inputs, contexts and errors
- **Async ready**: mix sync and async rules
- **Context-aware**: share state, services and configuration across rules
- **Resilient**: retries, timeouts, memoization and fallbacks built in
- **Extensible**: write your own combinators with the same `Rule` type
- **Instrumented**: `withDebug` and `withTap` for logging and metrics
- **Portable**: Node.js 22+ and modern browsers

## Core Concepts

### The Rule

At the heart of `ts-rules-composer` lies the **Rule** — a function that performs a single validation step.

Rules are:

- **Minimal**: they validate one thing only.
- **Composable**: they can be combined using higher-order combinators.
- **Pure** (ideally): they take an input and return a result, without mutating external state.
- **Async-compatible**: all rules can be sync or async, and combinators handle both transparently.
- **Context-aware**: optional `context` can be passed to any rule for dependency injection, configuration, or shared state.

#### Rule signature

```ts
type Rule<TInput, TError = string, TContext = unknown> =
  (input: TInput, context?: TContext) => Promise<RuleResult<TError>> | RuleResult<TError>;
```

- `TInput` – the type of input the rule receives
- `TError` – the type of error returned on failure (defaults to `string`)
- `TContext` – optional shared context object passed to the rule
- `Result` – your rule can return synchronously or asynchronously

#### Rule result

Rules must return one of two outcomes:

```ts
type RuleResult<TError = string> =
  | { outcome: "passed" }
  | { outcome: "failed"; error: TError };
```

Aggregating combinators change the error type: `every` and `oneOf` return a rule whose error is `TError[]` (one entry per failed rule), while `pipeRules`, `composeRules` and the rest keep a single `TError`.

Use the utility functions `pass()` and `fail(error)` to return results:

```ts
import { pass, fail } from 'ts-rules-composer';

const isEven = (n: number) =>
  n % 2 === 0 ? pass() : fail("Must be even");
```

#### Context example

Context is optional but powerful. It lets rules access external services, user configuration, or metadata.

```ts
type Ctx = { threshold: number };

const isAboveThreshold = (n: number, ctx?: Ctx) =>
  n > (ctx?.threshold ?? 0) ? pass() : fail("Below threshold");
```

When composing rules, context will be passed automatically to all child rules.

#### Composing rules

Rules are designed to be combined using **combinators** like `pipeRules`, `every`, `oneOf`, `when`, and `match`.

```ts
import { pipeRules } from 'ts-rules-composer';

const validate = pipeRules([
  isEven,
  isAboveThreshold
]);

const result = await validate(4, { threshold: 2 });
// → { outcome: "passed" }

const result2 = await validate(3, { threshold: 2 });
// → { outcome: "failed", error: "Must be even" }
```

---

Each rule is a **unit of validation** that plugs into powerful composition pipelines. You write simple rules and then combine them into expressive, testable flows using composable logic.

## Usage Examples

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

### Sketch: financial transaction pipeline

A sketch of how the combinators compose. Helper rules and services (`fraudService`, `validateCardNumber`, `bankAuthCheck` and so on) are assumed; see the linked file above for the runnable version.

```typescript
import {
  pipeRules,
  match,
  withRetry,
  withMemoize,
  withTimeout,
  when
} from 'ts-rules-composer';

// 1. Basic validators
const validateAmount = (tx: Transaction) =>
  tx.amount > 0 ? pass() : fail("Amount must be positive");

const validateCurrency = (tx: Transaction) =>
  SUPPORTED_CURRENCIES.includes(tx.currency)
    ? pass()
    : fail(`Unsupported currency: ${tx.currency}`);

// 2. Memoized fraud check (cached for 5 minutes)
const checkFraudRisk = withMemoize(
  async (tx: Transaction) => {
    const risk = await fraudService.assess(tx);
    return risk.score < 5 ? pass() : fail("High fraud risk");
  },
  tx => JSON.stringify([tx.userId, tx.amount, tx.recipient]),
  { ttl: 300000 }
);

// 3. Payment method handling
const validatePaymentMethod = match(
  tx => tx.paymentType,
  {
    "credit_card": pipeRules([
      validateCardNumber,
      validateExpiry,
      withTimeout(bankAuthCheck, 3000, "Bank auth timeout")
    ]),
    "crypto": validateWalletAddress,
    "bank_transfer": validateIBAN
  }
);

// 4. Complete pipeline
const validateTransaction = pipeRules([
  validateAmount,
  validateCurrency,
  
  // Only run fraud check for transactions > $1000
  when(
    tx => tx.amount > 1000,
    withRetry(checkFraudRisk, { attempts: 2 })
  ),
  
  validatePaymentMethod,
  
  // Compliance check (different for business/personal)
  match(
    tx => tx.accountType,
    {
      "business": validateBusinessTransfer,
      "personal": validatePersonalTransfer
    }
  )
]);

// Usage
const result = await validateTransaction(paymentRequest);
```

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

An outage is not a "no". In `mapOutcome`, a business failure built with `fail()` gives `mapping.failed`, but a failure the library caught (a rule that threw or timed out, which carries a `caughtCause`) gives `onError` and calls `onErrorCaught` with the cause. In the policy above, a sanctions-service outage makes the sanctions check `review`, while a listed applicant makes it `declined`. The policy then merges that with the other checks, so an outage plus debt above 50% still ends `declined`. See [Caught failures](#caught-failures-outages-stay-unknown).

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

## Error Handling Standardization

This library provides consistent error handling across all validation operations through a standardized system:

### Core Principles

1. **No Uncaught Exceptions (in `safe` mode, the default)** - Errors are converted to `RuleResult` objects. `unsafe` mode lets them propagate
2. **Type Safety** - Custom error types are preserved throughout operations
3. **Flexible Control** - Choose between safety and performance with error handling modes

### Standardization Functions

| Function                | Purpose                                                                 |
|-------------------------|-------------------------------------------------------------------------|
| `withSafeError`         | Wraps rules to catch exceptions and convert to failed validation results|
| `withSafePredicate`     | Safely handles predicate functions that may throw                       |
| `getNormalizedRule`     | Applies consistent error handling to single rules                       |
| `getNormalizedRules`    | Batch processes multiple rules with standardized error handling         |

### Error Handling Modes

Configure via `RuleSafetyOptions`:

```typescript
{
  errorHandlingMode?: 'safe' | 'unsafe',  // Default: 'safe'
  errorTransform?: (error: unknown) => TError // Custom error conversion
}
```

**Modes**:

- `safe`: (Default) All errors are caught and converted to validation failures. These failures keep the original error as `caughtCause`, so they stay distinguishable from business failures (see [Migrating from 1.x](#caught-failures-outages-stay-unknown)).
- `unsafe`: Lets exceptions propagate (for performance-critical paths). `errorTransform` has no effect in this mode, so passing both is a compile error.

### Error Flow

```mermaid
graph TD
    A[Raw Error] -->|Thrown| B{Handling Mode?}
    B -->|safe| C[Convert to RuleResult]
    B -->|unsafe| D[Propagate Exception]
    C --> E[Apply errorTransform if provided]
    E --> F[Return Failed Result]
```

### Error Handling Recipes

1. **For validation logic**:

   ```typescript
   // Safe mode with custom error transformation
   const rule = getNormalizedRule(myRule, {
     errorTransform: (e) => ({ code: 500, message: String(e) })
   });
   ```

2. **For performance-critical paths**:

   ```typescript
   // Unsafe mode - ensure calling code handles exceptions
   const fastRule = getNormalizedRule(highPerfRule, {
     errorHandlingMode: 'unsafe'
   });
   ```

3. **Custom error types**:

   ```typescript
   type APIError = { status: number };
   const apiRule: Rule<string, APIError> = /*...*/;
   // Preserves APIError type through all transformations
   ```

### Debugging Tips

Enable debug mode to get enhanced error information:

```typescript
import { withDebug } from 'ts-rules-composer';

const debugRule = withDebug(myRule, {
  onError: (error) => console.error('Rule failed:', error)
});
```

### Error Handling Precedence Rules

**Key Principle**: Composition configuration always overrides individual rule settings. This ensures consistent behavior within each composition block.

```mermaid
graph TD
    A[Composition Config] -->|Overrides| B[Individual Rule Config]
    style A stroke:#28cc9e,stroke-width:2px
    style B stroke:#ff9f43
```

#### Hierarchy of Control

1. **Composition-Level Setting** (Highest priority)
   - `pipeRules/composeRules/every/oneOf` configurations
2. **Rule-Level Configuration** (Only applies if composition allows)
   - `getNormalizedRule` settings
3. **Global Default** (`safe` mode)

#### Behavior Matrix

| Composition Mode | Rule Mode       | Effective Behavior       |
|------------------|-----------------|--------------------------|
| `safe`           | Any             | All rules run in safe mode |
| `unsafe`         | Not specified   | Rule's native behavior    |
| `unsafe`         | `safe`          | Rule runs in safe mode    |
| `unsafe`         | `unsafe`        | Rule runs in unsafe mode  |

#### Examples

**1. Composition Forces Safe Mode** (Overrides all rules)

```typescript
// All rules will use safe mode regardless of their own config
const pipeline = pipeRules([
  unsafeRule,                // Will be forced to safe mode
  getNormalizedRule(rule, {  // Configuration ignored
    errorHandlingMode: 'unsafe' 
  })
], {
  errorHandlingMode: 'safe'  // ← Takes precedence
})
```

**2. Unsafe Composition with Mixed Rules**

```typescript
// Rules can specify their own mode since composition allows it
const pipeline = pipeRules([
  unsafeRule,                // Runs in unsafe mode
  getNormalizedRule(rule, {  // Runs in safe mode
    errorHandlingMode: 'safe' 
  })
], {
  errorHandlingMode: 'unsafe' // ← Allows rule-level configs
})
```

## Guardrails and policy checks

When a rule decides whether something is allowed (a permission check, a safety policy, an LLM or fraud judge), a wrong "pass" costs more than a wrong "fail". These defaults and habits keep the failure side safe.

- **Fail closed on errors.** In the default `safe` mode a thrown exception becomes a failed result, so a crashing check never passes. Do not use `errorHandlingMode: "unsafe"` on policy rules unless the caller handles exceptions. See [Error handling modes](#error-handling-modes).
- **Never retry a decision.** `withRetry` retries failed results by default, so a "no" can be retried into a "yes". For policy checks use `retryOn: "thrown"`, which retries exceptions and caught failures (outages), never a business `fail(...)`. A caught failure isn't always transient (a bug or a malformed result is caught too), so filter by cause with `shouldRetry`. See [`withRetry`](#withretryrule-options).
- **Keep the reason when retries run out.** `onExhausted: "last-error"` returns the final error instead of `"MAX_RETRIES_EXCEEDED"`.
- **Key caches by identity.** `withMemoize` shares entries between callers with the same key, so include everything the verdict depends on (user, tenant, input id), build keys with `JSON.stringify([...])` rather than joining strings, and key by context when the result depends on who is asking. See [`withMemoize`](#withmemoizerule-keyfn-options).
- **Time out as a failure.** `withTimeout` returns your `timeoutError` as a failed result, so a slow dependency blocks the action instead of letting it through. It is a caught failure, so a decision toolkit routes it to `onError` rather than reading it as a "no".
- **Test the failure paths.** Assert that thrown errors, timeouts and exhausted retries all produce `outcome: "failed"`.

## Context Cloning Options

The library provides flexible context cloning strategies to balance between performance and correctness. You can control cloning behavior through `CompositionOptions`:

When `cloneContext` is enabled, the Context is cloned once for each composed Rule
invocation. That clone is shared by all child Rules in that invocation, so changes
made by one child Rule are visible to the others; the original Context is left
unchanged.

```typescript
type CompositionOptions = {
  cloneContext?: boolean;      // Enable/disable cloning
  cloneStrategy?: "shallow" | "json" | "structured"; // Defaults to "json"
} & RuleSafetyOptions;         // errorHandlingMode, errorTransform (see Error Handling)
```

### Cloning Strategies

The clone method is chosen by `cloneStrategy`. Without it, the JSON clone is used (it is never auto-upgraded to `structuredClone`):

| `cloneStrategy`   | Speed  | Depth | Special Types* | Circular Refs | Node.js | Browser |
|-------------------|--------|-------|----------------|---------------|---------|---------|
| `"shallow"`       | 🚀 Fast | Shallow | ❌ No         | ✅ Yes        | ✅      | ✅      |
| `"structured"`    | 🐢 Slow | Deep  | ✅ Yes         | ✅ Yes        | ✅      | Modern  |
| `"json"` (default) | 🏎 Fast | Deep  | ❌ No          | ❌ No         | ✅      | ✅      |

*Special Types: Date, Map, Set, RegExp, etc.

### Cloning examples

**1. Default Behavior (JSON clone)**

```typescript
// Uses the JSON clone
pipeRules(rules, { cloneContext: true })
```

**2. Force Shallow Clone**

```typescript
// Fastest option - only clones top-level properties
pipeRules(rules, { cloneContext: true, cloneStrategy: "shallow" })
```

**3. Force Structured Clone**

```typescript
// Most accurate - preserves special object types
pipeRules(rules, { cloneContext: true, cloneStrategy: "structured" })
// Falls back to the JSON clone if structuredClone isn't available
```

## Best Practices

1. **Small Rules** - Keep each rule focused
2. **Pure Functions** - Avoid side effects in rules
3. **Memoize** - Cache expensive validations
4. **Type Narrowing** - Use `requireContextRule` for safety
5. **Instrument** - Add metrics in production

## Comparison to Other Libraries

While many libraries focus on schema validation or static rules, `ts-rules-composer` is designed specifically for **composable business logic**, dynamic workflows, and contextual validation pipelines.

Here’s how it compares to popular alternatives:

| Library                                                                  | Type                    | Async | Context-Aware | Type Inference | Notes                                            |
| ------------------------------------------------------------------------ | ----------------------- | ----- | ------------- | -------------- | ------------------------------------------------ |
| **`ts-rules-composer`**                                                  | Rule engine, functional | ✅     | ✅             | ✅              | Built for composing complex, contextual rules    |
| [`zod`](https://github.com/colinhacks/zod)                               | Schema validation       | ✅     | ❌             | ✅              | Excellent for static object validation           |
| [`io-ts`](https://github.com/gcanti/io-ts)                               | Runtime type validation | ✅     | ❌             | ✅              | Powerful but requires deep functional patterns   |
| [`json-rules-engine`](https://github.com/CacheControl/json-rules-engine) | Declarative JSON rules  | ✅     | ❌             | ❌              | Config-based rules, limited type safety          |
| [`casl`](https://casl.js.org/)                                           | Authorization DSL       | ✅     | ✅             | ⚠️ Limited     | Great for access control, not general validation |

---

### When to use `ts-rules-composer`

Choose `ts-rules-composer` when your validation or rule logic:

- Involves **multiple branching paths**, retries, timeouts, or side effects
- Requires **shared context** (e.g. user metadata, database, external services)
- Needs **clean separation** of rule logic and pipeline composition
- Must run in both **Node.js or the browser**
- Should remain **type-safe** and **composable**

This library is not meant to replace schema validators like `zod`, but to complement them — it's ideal when your business logic **cannot be expressed declaratively** or **requires orchestration** of multiple validation steps.

## API Reference

### Core Functions

#### `pipeRules(rules, options?)`  

Sequentially executes rules left-to-right (fails fast)  

```typescript
const validateUser = pipeRules([
  validateEmailFormat,
  checkEmailUnique,
  validatePassword
], { cloneContext: true })
```

#### `composeRules(rules, options?)`  

Sequentially executes rules right-to-left (fails fast)  

```typescript
const processInput = composeRules([
  normalizeData,
  validateInput,
  sanitizeInput
])
```

#### `every(rules, options?)`  

Runs rules in parallel (collects all errors)  

```typescript
const validateProfile = every([
  validateAvatar,
  validateBio,
  validateLinks
])
```

### Control Flow

#### `match(accessor, cases, defaultCase?, options?)`  

Pattern matching routing

```typescript
const validatePayment = match(
  order => order.payment.type,
  {
    credit: validateCreditCard,
    paypal: validatePaypal,
    crypto: validateCrypto
  },
  fail("Unsupported payment method")
)
```

#### `when(condition, rule, options?)`  

Executes only if condition is true  

```typescript
const validateAdmin = when(
  user => user.role === "admin",
  checkAdminPrivileges
)
```

#### `unless(condition, rule, options?)`  

Executes only if condition is false  

```typescript
const validateGuest = unless(
  user => user.isVerified,
  requireVerification
)
```

#### `ifElse(condition, ifRule, elseRule?, options?)`  

Branch between two rules  

```typescript
const validateAge = ifElse(
  user => user.age >= 18,
  validateAdult,
  validateMinor
)
```

#### `oneOf(rules, options?)`  

Tries rules until one passes  

```typescript
const validateContact = oneOf(
  validateEmail,
  validatePhone,
  validateUsername
)
```

#### `withFallback(mainRule, fallbackRule, options?)`  

Fallback when main rule fails  

```typescript
const validateWithFallback = withFallback(
  primaryValidation,
  backupValidation
)
```

### Error Handling

#### `mapError(rule, transform)`  

Transforms error output  

```typescript
const friendlyErrors = mapError(
  validatePassword,
  err => `Security error: ${err}`
)
```

#### `not(rule, error, options?)`  

Inverts rule logic  

```typescript
const isNotBanned = not(
  checkBanStatus,
  "Account must be active"
)
```

A caught failure (an outage, carrying `caughtCause`) is returned unchanged: an unknown result is not inverted into a pass.

#### `withSafeError(rule, errorTransform?)`  

Wraps a rule to catch errors and convert them to failed RuleResults

```typescript
const customSafeRule = withSafeError(riskyRule, e => ({
  code: 500,
  message: String(e)
}));
```

#### `withSafePredicate(rule, errorTransform?)`  

Wraps a predicate function with error handling and type safety

```typescript
const safePredicate = withSafePredicate(
  (input: string) => input.length > 5,
  (err) => `Predicate failed: ${String(err)}`
);
```

### Performance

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

### Context Management

#### `requireContextRule(error, rule, typeGuard?)`  

Enforces context requirements  

```typescript
const authRule = requireContextRule(
  "Authentication required",
  (input, ctx: AuthContext) => checkPermissions(ctx.token),
  (ctx): ctx is AuthContext => !!ctx?.token
)
```

#### `withLazyContext(loader, rule)`  

Lazy-loads context  

```typescript
const profileRule = withLazyContext(
  userId => fetchProfile(userId),
  validateProfile
)
```

#### `hasContext(ctx)`  

Type guard for context  

```typescript
if (hasContext<AuthContext>(context)) {
  // context is now typed as AuthContext
}
```

### Instrumentation

#### `withDebug(rule, options)`  

Adds debug logging  

```typescript
const debugRule = withDebug(validateOrder, {
  name: "OrderValidation",
  onEnd: (input, result) => console.log(result)
})
```

#### `tap(effect)`  

Creates a standalone tap effect for use in composition pipelines

```typescript
pipeRules([
  tap((input) => console.log('Processing: ', input)),
  validateInput
])
```

#### `withTap(effect, options?)`  

Wraps a rule with side effects without modifying its result

```typescript
const loggedRule = withTap((input, result) => {
  analytics.trackValidation(input, result)
})

const ruleResult = await loggedRule(input)
```

### Utilities

#### `pass()`  

Creates success result  

```typescript
const success = pass()
```

#### `fail(error)`  

Creates failure result  

```typescript
const failure = fail("Invalid input")
```

#### `validateField(getter, rule, defaultValue?)`  

Validates object fields  

```typescript
const validateEmail = validateField(
  user => user.email,
  validateEmailFormat
)
```

#### `inject(dependency, ruleFactory)`  

Dependency injection  

```typescript
const createDbRule = (db: Database) => (input: string) =>
  db.exists(input) ? pass() : fail("Not found")

const dbRule = inject(database, createDbRule)
```

## Cheat Sheet

### Core

| Function | Description | Example |
|----------|-------------|---------|
| `pipeRules` | Sequential validation left-right (fail-fast) | `pipeRules([checkA, checkB])` |
| `composeRules` | Sequential validation right-left (fail-fast) | `composeRules([checkA, checkB])` |
| `every` | Parallel validation (collect all errors) | `every([checkX, checkY])` |
| `match` | Pattern matching routing | `match(getUserType, { admin: ruleA, user: ruleB })` |
| `ifElse` | Conditional routing | `ifElse(isUnderAge, validateMinorAccount, validateAdultAccount)` |

### Combinators (summary)

| Combinator | Purpose | Example |
|------------|---------|---------|
| `when` | Conditional execution | `when(isAdmin, validateAdmin)` |
| `unless` | Negative condition | `unless(isGuest, validateAccount)` |
| `not` | Invert rule logic | `not(isBanned, "Must not be banned")` |
| `oneOf` | First-successful validation | `oneOf([validateV1, validateV2])` |
| `withFallback` | Fallback rule | `withFallback(primary, backup)` |

### Performance (summary)

| Utility | Use Case | Example |
|---------|----------|---------|
| `withMemoize` | Cache results | `withMemoize(expensiveCheck, input => input.id, { ttl: 30000 })` |
| `withTimeout` | Add time limit | `withTimeout(networkCall, 3000, "Timeout")` |
| `withRetry` | Automatic retries | `withRetry(unstableAPI, { attempts: 3 })` |

### Instrumentation (summary)

| Tool | Purpose | Example |
|------|---------|---------|
| `withDebug` | Debug logging | `withDebug(rule, { name: "Validation" })` |
| `tap` | Side effects | `tap((input, context) => log(input))` |

## Migrating from 1.x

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

### Diagrams and graph JSON

Rule diagrams from `toMermaid` are unchanged. `toGraph` JSON is now `version: 2` and has three new node kinds, `outcome`, `mapOutcome` and `combine`; a decision graph also carries `outcomes` and `onError`. Code that switches over `GraphNode` kinds exhaustively must handle the new ones.

### Caught failures (outages) stay unknown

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

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feat/amazing-feature`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feat/amazing-feature`)
5. Open a Pull Request

## License

MIT © Breno Magalhães  
**Like this project?** ⭐️ [Star it on GitHub](https://github.com/Brenopms/ts-rules-composer)
