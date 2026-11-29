import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Decision,
  defineOutcomes,
  fail,
  named,
  type OutcomeOf,
  pass,
  pipeRules,
  type Rule,
} from "../lib";
import { toMermaid } from "../lib/mermaid";

// Types
type CreditApplication = {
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
const sanctionsService = {
  isListed: vi.fn<(applicantId: string) => Promise<boolean>>(),
};
const creditBureau = {
  score: vi.fn<(applicantId: string) => Promise<number>>(),
};
const fraudService = {
  riskScore: vi.fn<(app: CreditApplication) => Promise<number>>(),
};

// Policy (from docs/ideas/credit-approval.example.ts, updated to today's API)
// Order is precedence: an earlier outcome outranks every later one.
const credit = defineOutcomes(["declined", "review", "approved"], {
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

// Only local checks go in the pipe: an exception there fails the pipe, and
// a failed eligibility check declines.
const eligibility = credit.mapOutcome(
  pipeRules([isAdult, isSupportedCountry]),
  { failed: "declined" },
);

// Its own mapOutcome, so a sanctions-service outage becomes "review".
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

// New accounts asking for a lot always get a human look.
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

const applicant: CreditApplication = {
  applicantId: "app-001",
  country: "US",
  age: 34,
  requestedAmount: 5_000,
  monthlyIncome: 6_000,
  monthlyDebt: 1_200,
  employment: "employed",
  accountAgeDays: 800,
};

beforeEach(() => {
  vi.resetAllMocks();
  sanctionsService.isListed.mockResolvedValue(false);
  creditBureau.score.mockResolvedValue(720);
  fraudService.riskScore.mockResolvedValue(0.1);
});

describe("credit policy decision graph", () => {
  it("draws the policy with outcomes as end nodes", () => {
    // Wide enough for the combine title to show what stops the run.
    expect(toMermaid(creditPolicy, { maxLabelLength: 60 })).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  subgraph root_sg["combine: strongest wins, in order, stops at declined"]',
        '  root_in(("fork"))',
        '  root_decisions_0_rule_steps_0["applicant is an adult"]',
        '  root_decisions_0_rule_steps_1["country is supported"]',
        '  root_decisions_0_passed(["approved"])',
        '  root_decisions_0_failed(["declined"])',
        '  root_decisions_1_rule["applicant is not sanctioned"]',
        '  root_decisions_1_passed(["approved"])',
        '  root_decisions_1_failed(["declined"])',
        '  root_decisions_2{"debt to income above 50#37;"}',
        '  root_decisions_2_ifTrue(["declined"])',
        '  root_decisions_2_ifFalse{"debt to income above 35#37;"}',
        '  root_decisions_2_ifFalse_ifTrue(["review"])',
        '  root_decisions_2_ifFalse_ifFalse(["approved"])',
        '  root_decisions_3{"employment"}',
        '  root_decisions_3_cases_0(["approved"])',
        '  root_decisions_3_cases_1(["review"])',
        '  root_decisions_3_cases_2(["declined"])',
        '  root_decisions_3_default(["review"])',
        '  root_decisions_4{"new account asking over 20k"}',
        '  root_decisions_4_ifTrue(["review"])',
        '  root_decisions_4_ifFalse(["approved"])',
        '  subgraph root_decisions_5_sg["combine: strongest wins, parallel"]',
        '  root_decisions_5_in(("fork"))',
        '  root_decisions_5_decisions_0["credit bureau score"]',
        '  root_decisions_5_decisions_1["fraud risk"]',
        '  root_decisions_5_out(("merge"))',
        "  end",
        '  root_out(("merge"))',
        "  end",
        '  outcome(["declined / review / approved"])',
        "  input --> root_in",
        '  root_in -->|"1"| root_decisions_0_rule_steps_0',
        "  root_decisions_0_rule_steps_0 --> root_decisions_0_rule_steps_1",
        '  root_decisions_0_rule_steps_1 -->|"pass"| root_decisions_0_passed',
        '  root_decisions_0_rule_steps_0 -.->|"fail"| root_decisions_0_failed',
        '  root_decisions_0_rule_steps_1 -.->|"fail"| root_decisions_0_failed',
        "  root_decisions_0_passed --> root_out",
        "  root_decisions_0_failed --> root_out",
        '  root_in -->|"2"| root_decisions_1_rule',
        '  root_decisions_1_rule -->|"pass"| root_decisions_1_passed',
        '  root_decisions_1_rule -.->|"fail"| root_decisions_1_failed',
        "  root_decisions_1_passed --> root_out",
        "  root_decisions_1_failed --> root_out",
        '  root_in -->|"3"| root_decisions_2',
        '  root_decisions_2 -->|"yes"| root_decisions_2_ifTrue',
        '  root_decisions_2 -->|"no"| root_decisions_2_ifFalse',
        '  root_decisions_2_ifFalse -->|"yes"| root_decisions_2_ifFalse_ifTrue',
        '  root_decisions_2_ifFalse -->|"no"| root_decisions_2_ifFalse_ifFalse',
        "  root_decisions_2_ifTrue --> root_out",
        "  root_decisions_2_ifFalse_ifTrue --> root_out",
        "  root_decisions_2_ifFalse_ifFalse --> root_out",
        '  root_in -->|"4"| root_decisions_3',
        '  root_decisions_3 -->|"employed"| root_decisions_3_cases_0',
        '  root_decisions_3 -->|"self_employed"| root_decisions_3_cases_1',
        '  root_decisions_3 -->|"unemployed"| root_decisions_3_cases_2',
        '  root_decisions_3 -->|"default"| root_decisions_3_default',
        "  root_decisions_3_cases_0 --> root_out",
        "  root_decisions_3_cases_1 --> root_out",
        "  root_decisions_3_cases_2 --> root_out",
        "  root_decisions_3_default --> root_out",
        '  root_in -->|"5"| root_decisions_4',
        '  root_decisions_4 -->|"yes"| root_decisions_4_ifTrue',
        '  root_decisions_4 -->|"no"| root_decisions_4_ifFalse',
        "  root_decisions_4_ifTrue --> root_out",
        "  root_decisions_4_ifFalse --> root_out",
        '  root_in -->|"6"| root_decisions_5_in',
        "  root_decisions_5_in --> root_decisions_5_decisions_0",
        "  root_decisions_5_decisions_0 --> root_decisions_5_out",
        "  root_decisions_5_in --> root_decisions_5_decisions_1",
        "  root_decisions_5_decisions_1 --> root_decisions_5_out",
        "  root_decisions_5_out --> root_out",
        "  root_out --> outcome",
      ].join("\n"),
    );
  });

  it("declines an ineligible applicant without calling the paid services", async () => {
    const result = await creditPolicy({ ...applicant, age: 16 });

    expect(result).toEqual({ outcome: "declined" });
    expect(sanctionsService.isListed).not.toHaveBeenCalled();
    expect(creditBureau.score).not.toHaveBeenCalled();
    expect(fraudService.riskScore).not.toHaveBeenCalled();
  });
});
