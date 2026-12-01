/**
 * Historical draft, written before the Decisions specs. It was not moved to
 * examples/; the maintained version is src/test/helpers/credit-policy.ts.
 *
 * Design fixture for the 2.0 Decisions API (SPEC-decisions.md).
 * Move to examples/credit-approval.example.ts once the API lands
 * (examples/ is type-checked by tsconfig.json).
 */
import type { Decision, OutcomeOf, Rule } from "ts-rules-composer";
import { defineOutcomes, fail, pass, pipeRules } from "ts-rules-composer";
import { toMermaid } from "ts-rules-composer/mermaid";

// Types
interface CreditApplication {
  applicantId: string;
  country: string;
  age: number;
  requestedAmount: number;
  monthlyIncome: number;
  monthlyDebt: number;
  employment: "employed" | "self_employed" | "unemployed";
  accountAgeDays: number;
}

// Mock services (each call costs money)
const sanctionsService = {
  isListed: async (_applicantId: string) => false,
};

const creditBureau = {
  score: async (_applicantId: string) => 720,
};

const fraudService = {
  riskScore: async (_app: CreditApplication) => 0.1,
};

// 1. The outcome set, declared once.
//    Order is precedence: an earlier outcome outranks every later one.
//    A failure caught by a decision combinator becomes "review".
const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});
type CreditOutcome = OutcomeOf<typeof credit>; // "declined" | "review" | "approved"

const SUPPORTED_COUNTRIES = ["US", "GB", "DE"];

// 2. Plain Rules: answer "is this application valid?". Unchanged from 1.x,
//    except results now read `outcome` instead of `status`.
const isAdult: Rule<CreditApplication> = (app) =>
  app.age >= 18 ? pass() : fail("Applicant must be an adult");

const isSupportedCountry: Rule<CreditApplication> = (app) =>
  SUPPORTED_COUNTRIES.includes(app.country)
    ? pass()
    : fail(`Unsupported country: ${app.country}`);

const isNotSanctioned: Rule<CreditApplication> = async (app) =>
  (await sanctionsService.isListed(app.applicantId))
    ? fail("Applicant is on a sanctions list")
    : pass();

// Only local, side-effect-free checks go in the pipe: pipeRules turns an
// exception into "failed", which mapOutcome below would read as a decline.
const isEligible: Rule<CreditApplication> = pipeRules([
  isAdult,
  isSupportedCountry,
]);

// 3. Rule -> Decision. A failed eligibility check declines the application.
//    A passed one has no objection: `passed` defaults to the last declared
//    outcome ("approved"), so it doesn't need to be written.
const eligibility = credit.mapOutcome(isEligible, { failed: "declined" });

//    The external call gets its own mapOutcome. mapOutcome runs the rule
//    without withSafeError, so a listed applicant is declined but a
//    sanctions-service outage becomes onError ("review"), not a decline.
const sanctions = credit.mapOutcome(isNotSanctioned, { failed: "declined" });

// 4. Branching with bare outcome strings (typo-checked against CreditOutcome).
//    Predicates are plain booleans; the input type comes from the predicate.
const debtToIncome = (app: CreditApplication) =>
  app.monthlyDebt / app.monthlyIncome;

const affordability = credit.ifElse(
  (app: CreditApplication) => debtToIncome(app) > 0.5,
  "declined",
  credit.ifElse((app: CreditApplication) => debtToIncome(app) > 0.35, "review", "approved"),
);

// 5. Pick an outcome by key; a default is required.
const employment = credit.match(
  (app: CreditApplication) => app.employment,
  {
    employed: "approved",
    self_employed: "review",
    unemployed: "declined",
  },
  "review",
);

// 6. A hand-written decision that computes its outcome from data.
//    `credit.outcome()` builds a typed result, like pass()/fail() do for rules.
const bureauScore: Decision<CreditApplication, CreditOutcome> = async (app) => {
  const score = await creditBureau.score(app.applicantId);
  if (score >= 700) return credit.outcome("approved");
  if (score >= 600) return credit.outcome("review");
  return credit.outcome("declined");
};

const fraudRisk: Decision<CreditApplication, CreditOutcome> = async (app) => {
  const risk = await fraudService.riskScore(app);
  return risk > 0.7 ? credit.outcome("declined") : risk > 0.3
    ? credit.outcome("review")
    : credit.outcome("approved");
};

// 7. New accounts asking for a lot always get a human look.
const newAccountLargeLoan: Decision<CreditApplication, CreditOutcome> = credit.ifElse(
  (app) =>
    app.accountAgeDays < 90 && app.requestedAmount > 20_000,
  "review",
  "approved",
);

// 8. Independent paid checks run in parallel; the run waits for both.
const externalChecks = credit.combineAll([bureauScore, fraudRisk]);

// 9. The full policy. Sequential (default): strongest outcome wins, and the
//    run stops as soon as "declined" appears, so an ineligible applicant never
//    triggers the paid bureau and fraud calls.
const creditPolicy = credit.combine([
  eligibility,
  sanctions,
  affordability,
  employment,
  newAccountLargeLoan,
  externalChecks,
]);

// Example usage
(async () => {
  const base: CreditApplication = {
    applicantId: "app-001",
    country: "US",
    age: 34,
    requestedAmount: 5_000,
    monthlyIncome: 6_000,
    monthlyDebt: 1_200,
    employment: "employed",
    accountAgeDays: 800,
  };

  // { outcome: "approved" }
  console.log(await creditPolicy(base));

  // { outcome: "review" } (self-employed)
  console.log(await creditPolicy({ ...base, employment: "self_employed" }));

  // { outcome: "declined" } (stops at eligibility; no bureau/fraud calls)
  console.log(await creditPolicy({ ...base, age: 16 }));

  // { outcome: "review" } (sanctions service is down -> onError, not a decline)
  const isListed = sanctionsService.isListed;
  sanctionsService.isListed = async () => {
    throw new Error("sanctions service unavailable");
  };
  console.log(await creditPolicy(base));
  sanctionsService.isListed = isListed;

  // { outcome: "review" } (bureau is down -> onError)
  creditBureau.score = async () => {
    throw new Error("bureau unavailable");
  };
  console.log(await creditPolicy(base));

  // Outcomes as end nodes in the diagram
  console.log(toMermaid(creditPolicy));
})();
