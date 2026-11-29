import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Decision,
  defineOutcomes,
  fail,
  type OutcomeOf,
  pass,
  type Rule,
} from "../lib";
import {
  affordability,
  applicant,
  type CreditApplication,
  credit,
  creditBureau,
  creditPolicy,
  employment,
  fraudService,
  sanctionsService,
} from "./helpers/credit-policy";

// Checks the code blocks of the README "Decisions" section: each one is
// copied here verbatim (inside a test when it redeclares a name), with only
// the declarations it assumes added around it.

const readme = readFileSync(
  new URL("../../README.md", import.meta.url),
  "utf8",
);

beforeEach(() => {
  vi.resetAllMocks();
  sanctionsService.isListed.mockResolvedValue(false);
  creditBureau.score.mockResolvedValue(720);
  fraudService.riskScore.mockResolvedValue(0.1);
});

describe("README Decisions: Build a policy", () => {
  it("shows the tested credit policy verbatim", () => {
    const source = readFileSync(
      new URL("./helpers/credit-policy.ts", import.meta.url),
      "utf8",
    );
    const start = source.indexOf("const SUPPORTED_COUNTRIES");
    const end = source.indexOf("]);", source.indexOf("const creditPolicy")) + 3;

    // The README shows the policy as plain declarations, without `export`.
    const policy = source.slice(start, end).replace(/^export /gm, "");

    expect(readme).toContain(`\`\`\`ts\n${policy}\n\`\`\``);
  });

  it("gives the outcomes the README lists", async () => {
    expect(await creditPolicy(applicant)).toEqual({ outcome: "approved" });
    expect(
      await creditPolicy({ ...applicant, employment: "self_employed" }),
    ).toEqual({ outcome: "review" });
    expect(await creditPolicy({ ...applicant, age: 16 })).toEqual({
      outcome: "declined",
    });
  });

  it("calls no service for an ineligible applicant", async () => {
    await creditPolicy({ ...applicant, age: 16 });

    expect(sanctionsService.isListed).not.toHaveBeenCalled();
    expect(creditBureau.score).not.toHaveBeenCalled();
    expect(fraudService.riskScore).not.toHaveBeenCalled();
  });

  it("declines a listed applicant but reviews a sanctions outage", async () => {
    sanctionsService.isListed.mockResolvedValueOnce(true);
    expect(await creditPolicy(applicant)).toEqual({ outcome: "declined" });

    sanctionsService.isListed.mockRejectedValueOnce(new Error("down"));
    expect(await creditPolicy(applicant)).toEqual({ outcome: "review" });
  });

  it("still declines a sanctions outage when debt is above 50%", async () => {
    sanctionsService.isListed.mockRejectedValueOnce(new Error("down"));

    // The sanctions check gives review; affordability declines, and declined wins.
    expect(await creditPolicy({ ...applicant, monthlyDebt: 3_600 })).toEqual({
      outcome: "declined",
    });
  });
});

describe("README Decisions: Declare the outcomes", () => {
  it("declares the set in precedence order", () => {
    const credit = defineOutcomes(["declined", "review", "approved"], {
      onError: "review",
    });
    type CreditOutcome = OutcomeOf<typeof credit>; // "declined" | "review" | "approved"
    const labels: readonly CreditOutcome[] = credit.outcomes;

    expect(labels).toEqual(["declined", "review", "approved"]);
    expect(credit.onError).toBe("review");
  });
});

describe("README Decisions: Precedence and early stop", () => {
  it("runs every check with runEveryCheck", async () => {
    const audited = credit.combine([affordability, employment], {
      resolver: credit.resolvers.runEveryCheck,
    });
    const later = vi.fn<Decision<CreditApplication, OutcomeOf<typeof credit>>>(
      () => credit.outcome("approved"),
    );
    const declinedFirst = credit.combine(
      [() => credit.outcome("declined"), later],
      { resolver: credit.resolvers.runEveryCheck },
    );

    expect(await audited({ ...applicant, monthlyDebt: 4_000 })).toEqual({
      outcome: "declined",
    });
    expect(await declinedFirst(applicant)).toEqual({ outcome: "declined" });
    expect(later).toHaveBeenCalledOnce();
  });
});

describe("README Decisions: When something goes wrong", () => {
  it("gives the local onError and reports the failure", async () => {
    const logger = { warn: vi.fn() };
    const failure = new Error("employment service down");
    const byEmployment = (_app: CreditApplication): string => {
      throw failure;
    };
    const cases = { employed: "approved" } as const;

    const credit = defineOutcomes(["declined", "review", "approved"], {
      onError: "review",
      onErrorCaught: (error) => logger.warn("credit decision failed", error),
    });

    // A broken employment lookup declines instead of sending the case to review.
    const strictEmployment = credit.match(byEmployment, cases, "review", {
      onError: "declined",
    });

    expect(await strictEmployment(applicant)).toEqual({ outcome: "declined" });
    expect(logger.warn).toHaveBeenCalledWith("credit decision failed", failure);
  });
});

describe("README Decisions: Rules inside decisions", () => {
  const hasIdDocument: Rule<CreditApplication> = () => pass();

  it("approves complete paperwork and reviews missing paperwork", async () => {
    const hasPayslip = vi.fn<Rule<CreditApplication>>(() => pass());

    const documents = defineOutcomes(["failed", "passed"], {
      onError: "failed",
    });

    const documentsComplete = documents.combine([hasPayslip, hasIdDocument]);
    const paperwork = credit.mapOutcome(documentsComplete, {
      failed: "review",
    });

    expect(await paperwork(applicant)).toEqual({ outcome: "approved" });
    hasPayslip.mockReturnValueOnce(fail("No payslip"));
    expect(await paperwork(applicant)).toEqual({ outcome: "review" });
  });
});
