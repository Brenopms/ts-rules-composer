/**
 * The credit policy fixture (from docs/specs/one-pagers/credit-approval.example.ts,
 * updated to today's API), with its paid services mocked. Shared by
 * decision-graph.spec.ts and readme-decisions.spec.ts.
 */
import { vi } from "vitest";
import {
  type Decision,
  defineOutcomes,
  fail,
  named,
  type OutcomeOf,
  pass,
  pipeRules,
  type Rule,
} from "../../lib";

// Types
export type CreditApplication = {
  applicantId: string;
  country: string;
  age: number;
  requestedAmount: number;
  monthlyIncome: number;
  monthlyDebt: number;
  employment: "employed" | "self_employed" | "unemployed";
  accountAgeDays: number;
};

// Mock services (each call costs money)
export const sanctionsService = {
  isListed: vi.fn<(applicantId: string) => Promise<boolean>>(),
};
export const creditBureau = {
  score: vi.fn<(applicantId: string) => Promise<number>>(),
};
export const fraudService = {
  riskScore: vi.fn<(app: CreditApplication) => Promise<number>>(),
};

// Policy. README.md "Decisions" copies it from SUPPORTED_COUNTRIES to creditPolicy.
// Order is precedence: an earlier outcome outranks every later one.
export const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});
type CreditOutcome = OutcomeOf<typeof credit>;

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

export const affordability = credit.ifElse(
  debtToIncomeAbove(50),
  "declined",
  credit.ifElse(debtToIncomeAbove(35), "review", "approved"),
);

export const employment = credit.match(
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
export const creditPolicy = credit.combine([
  eligibility,
  sanctions,
  affordability,
  employment,
  newAccountLargeLoan,
  externalChecks,
]);

export const applicant: CreditApplication = {
  applicantId: "app-001",
  country: "US",
  age: 34,
  requestedAmount: 5_000,
  monthlyIncome: 6_000,
  monthlyDebt: 1_200,
  employment: "employed",
  accountAgeDays: 800,
};
