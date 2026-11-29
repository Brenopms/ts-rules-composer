import { defineOutcomes, named } from "../../lib";

// The README "Quick start: decisions" block, verbatim from the Loan type to
// the end of decideLoan (pinned by readme-quick-start.spec.ts).

type Loan = { debtToIncome: number };

const loan = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});

const debtAbove = (percent: number) =>
  named(
    `debt above ${percent}%`,
    (app: Loan) => app.debtToIncome > percent / 100,
  );

export const decideLoan = loan.ifElse(
  debtAbove(50),
  "declined",
  loan.ifElse(debtAbove(35), "review", "approved"),
);
