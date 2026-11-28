import { describe, expect, it } from "vitest";
import { toGraph } from "../graph/to-graph";
import {
  type Decision,
  defineOutcomes,
  fail,
  ifElse,
  match,
  named,
  not,
  pass,
  pipeRules,
  type Rule,
  tap,
  withTimeout,
} from "../index";
import { toMermaid } from "./to-mermaid";

type App = { debtToIncome: number };
type CreditOutcome = "declined" | "review" | "approved";

const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});

const above = (limit: number) =>
  named(
    `debt to income above ${limit}%`,
    (app: App) => app.debtToIncome > limit,
  );

const affordability = credit.ifElse(
  above(50),
  "declined",
  credit.ifElse(above(35), "review", "approved"),
);

const bureauScore: Decision<App, CreditOutcome> = () =>
  credit.outcome("review");

describe("toMermaid on a toolkit match", () => {
  type Applicant = { employment: string };
  const byEmployment = named("employment", (app: Applicant) => app.employment);

  it("draws keyed edges to outcome stadiums and the default", () => {
    const employment = credit.match(
      byEmployment,
      { employed: "approved", unemployed: "declined" },
      "review",
    );

    expect(toMermaid(employment)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"employment"}',
        '  root_cases_0(["approved"])',
        '  root_cases_1(["declined"])',
        '  root_default(["review"])',
        "  input --> root",
        '  root -->|"employed"| root_cases_0',
        '  root -->|"unemployed"| root_cases_1',
        '  root -->|"default"| root_default',
      ].join("\n"),
    );
  });

  it("connects a decision case to the outcome-set terminal", () => {
    const scored: Decision<Applicant, CreditOutcome> = () =>
      credit.outcome("review");
    const employment = credit.match(
      byEmployment,
      { contractor: named("bureauScore", scored) },
      "review",
    );

    expect(toMermaid(employment)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"employment"}',
        '  root_cases_0["bureauScore"]',
        '  root_default(["review"])',
        '  outcome(["declined / review / approved"])',
        "  input --> root",
        '  root -->|"contractor"| root_cases_0',
        '  root -->|"default"| root_default',
        "  root_cases_0 --> outcome",
      ].join("\n"),
    );
  });

  it("escapes hostile case keys", () => {
    const employment = credit.match(
      byEmployment,
      { 'x"|> evil': "declined" },
      "review",
    );

    expect(toMermaid(employment)).toContain(
      '  root -->|"x#34;#124;#62; evil"| root_cases_0',
    );
  });
});

describe("toMermaid on a toolkit mapOutcome", () => {
  const hasIncome: Rule<App> = named("has income", (app: App) =>
    app.debtToIncome >= 0 ? pass() : fail("no income"),
  );
  const notSanctioned: Rule<App> = named("not sanctioned", () => pass());

  it("draws the rule, then pass and fail edges to the mapped stadiums", () => {
    const decide = credit.mapOutcome(pipeRules([hasIncome, notSanctioned]), {
      failed: "declined",
    });

    expect(toMermaid(decide)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root_rule_steps_0["has income"]',
        '  root_rule_steps_1["not sanctioned"]',
        '  root_passed(["approved"])',
        '  root_failed(["declined"])',
        "  input --> root_rule_steps_0",
        "  root_rule_steps_0 --> root_rule_steps_1",
        '  root_rule_steps_1 -->|"pass"| root_passed',
        '  root_rule_steps_0 -.->|"fail"| root_failed',
        '  root_rule_steps_1 -.->|"fail"| root_failed',
      ].join("\n"),
    );
  });

  it("keeps a not's yes/no labels on the mapped edges", () => {
    const decide = credit.mapOutcome(not(hasIncome, "has income"), {
      failed: "review",
    });

    expect(toMermaid(decide)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  subgraph root_rule_sg["not"]',
        '  root_rule_rule["has income"]',
        "  end",
        '  root_rule_gate{"inner failed?"}',
        '  root_passed(["approved"])',
        '  root_failed(["review"])',
        "  input --> root_rule_rule",
        "  root_rule_rule --> root_rule_gate",
        '  root_rule_gate -->|"yes"| root_passed',
        '  root_rule_gate -.->|"no"| root_failed',
      ].join("\n"),
    );
  });

  it("draws no failed end for an empty pipeRules", () => {
    const decide = credit.mapOutcome(pipeRules<App>([]), {
      failed: "declined",
    });

    expect(toMermaid(decide)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root_rule("no rules")',
        '  root_passed(["approved"])',
        "  input --> root_rule",
        '  root_rule -->|"pass"| root_passed',
      ].join("\n"),
    );
  });

  it("draws both stadiums over not(tap(...)): exits are structural", () => {
    // tap always passes, so "declined" is unreachable; no reachability analysis is done.
    const decide = credit.mapOutcome(
      not(tap(named("log", () => undefined)), "logged"),
      {
        failed: "declined",
      },
    );

    expect(toMermaid(decide)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  subgraph root_rule_sg["not"]',
        '  root_rule_rule("log")',
        "  end",
        '  root_rule_gate{"inner failed?"}',
        '  root_passed(["approved"])',
        '  root_failed(["declined"])',
        "  input --> root_rule_rule",
        "  root_rule_rule --> root_rule_gate",
        '  root_rule_gate -->|"yes"| root_passed',
        '  root_rule_gate -.->|"no"| root_failed',
      ].join("\n"),
    );
  });

  it("draws a toolkit step of the wrapped rule as one box with a fail port", () => {
    // A toolkit whose outcomes are all rule outcomes type-checks as a Rule.
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const pipeline = pipeRules([
      passing.mapOutcome(hasIncome, { failed: "passed" }),
    ]);

    expect(toMermaid(credit.mapOutcome(pipeline, { failed: "declined" }))).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root_rule_steps_0["rule #35;1"]',
        '  root_passed(["approved"])',
        '  root_failed(["declined"])',
        "  input --> root_rule_steps_0",
        '  root_rule_steps_0 -->|"pass"| root_passed',
        '  root_rule_steps_0 -.->|"fail"| root_failed',
      ].join("\n"),
    );
  });

  it("ends both mapped paths under a toolkit branch, with no terminal", () => {
    const policy = credit.ifElse(
      above(50),
      "declined",
      credit.mapOutcome(hasIncome, { failed: "review" }),
    );

    expect(toMermaid(policy)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"debt to income above 50#37;"}',
        '  root_ifTrue(["declined"])',
        '  root_ifFalse_rule["has income"]',
        '  root_ifFalse_passed(["approved"])',
        '  root_ifFalse_failed(["review"])',
        "  input --> root",
        '  root -->|"yes"| root_ifTrue',
        '  root -->|"no"| root_ifFalse_rule',
        '  root_ifFalse_rule -->|"pass"| root_ifFalse_passed',
        '  root_ifFalse_rule -.->|"fail"| root_ifFalse_failed',
      ].join("\n"),
    );
  });

  it("escapes and cuts the mapped outcomes", () => {
    const hostile = defineOutcomes(['x"]) --> evil', "a fairly long outcome"], {
      onError: "a fairly long outcome",
    });
    const text = toMermaid(
      hostile.mapOutcome(hasIncome, { failed: 'x"]) --> evil' }),
      { maxLabelLength: 12 },
    );

    expect(text).toContain('  root_failed(["x#34;#93;#41; --#62; ev#8230;"])');
    expect(text).toContain('  root_passed(["a fairly lo#8230;"])');
  });

  describe("over another toolkit's decision", () => {
    const paperwork = defineOutcomes(["failed", "passed"], {
      onError: "failed",
    });

    it("draws it as one box labelled with its test, with pass and fail edges", () => {
      const paperworkCheck = paperwork.ifElse(above(50), "failed", "passed");

      expect(
        toMermaid(credit.mapOutcome(paperworkCheck, { failed: "declined" })),
      ).toBe(
        [
          "flowchart TD",
          "  input([input])",
          '  root_rule["debt to income above 50#37;"]',
          '  root_passed(["approved"])',
          '  root_failed(["declined"])',
          "  input --> root_rule",
          '  root_rule -->|"pass"| root_passed',
          '  root_rule -.->|"fail"| root_failed',
        ].join("\n"),
      );
    });

    it("labels a wrapped match by its selector", () => {
      const byKind = named("claim kind", (app: { kind: string }) => app.kind);
      const kindCheck = paperwork.match(byKind, { home: "passed" }, "failed");

      expect(
        toMermaid(credit.mapOutcome(kindCheck, { failed: "declined" })),
      ).toContain('  root_rule["claim kind"]');
    });

    it("labels a wrapped mapOutcome, which has no label of its own, `decision`", () => {
      const inner = paperwork.mapOutcome(
        named("has form", () => pass()),
        { failed: "failed" },
      );

      expect(
        toMermaid(credit.mapOutcome(inner, { failed: "declined" })),
      ).toContain('  root_rule["decision"]');
    });

    it("escapes and cuts the box label", () => {
      const hostile = named(
        'x"]) --> evil test',
        (app: App) => app.debtToIncome > 1,
      );
      const text = toMermaid(
        credit.mapOutcome(paperwork.ifElse(hostile, "failed", "passed"), {
          failed: "declined",
        }),
        { maxLabelLength: 12 },
      );

      expect(text).toContain('  root_rule["x#34;#93;#41; --#62; ev#8230;"]');
    });
  });
});

describe("toMermaid on a decision", () => {
  it("draws outcome leaves as stadiums that end their path", () => {
    expect(toMermaid(affordability)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"debt to income above 50#37;"}',
        '  root_ifTrue(["declined"])',
        '  root_ifFalse{"debt to income above 35#37;"}',
        '  root_ifFalse_ifTrue(["review"])',
        '  root_ifFalse_ifFalse(["approved"])',
        "  input --> root",
        '  root -->|"yes"| root_ifTrue',
        '  root -->|"no"| root_ifFalse',
        '  root_ifFalse -->|"yes"| root_ifFalse_ifTrue',
        '  root_ifFalse -->|"no"| root_ifFalse_ifFalse',
      ].join("\n"),
    );
  });

  it("ignores failEdges", () => {
    const withDecision = credit.ifElse(above(50), "declined", bureauScore);

    expect(toMermaid(withDecision, { failEdges: true })).toBe(
      toMermaid(withDecision),
    );
  });

  it("draws a hand-written decision alone as a rule diagram", () => {
    expect(toMermaid(bureauScore)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root["bureauScore"]',
        "  passed([passed])",
        "  input --> root",
        "  root --> passed",
      ].join("\n"),
    );
  });

  it("connects a hand-written decision under a toolkit branch to the outcome-set terminal", () => {
    expect(toMermaid(credit.ifElse(above(50), "declined", bureauScore))).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"debt to income above 50#37;"}',
        '  root_ifTrue(["declined"])',
        '  root_ifFalse["bureauScore"]',
        '  outcome(["declined / review / approved"])',
        "  input --> root",
        '  root -->|"yes"| root_ifTrue',
        '  root -->|"no"| root_ifFalse',
        "  root_ifFalse --> outcome",
      ].join("\n"),
    );
  });

  it("cuts the outcome-set terminal at maxLabelLength", () => {
    const text = toMermaid(credit.ifElse(above(50), "declined", bureauScore), {
      maxLabelLength: 12,
    });

    expect(text).toContain('  outcome(["declined / #8230;"])');
  });

  it("labels an unnamed decision side `decision #n`", () => {
    const text = toMermaid(
      credit.ifElse(above(50), "declined", () => credit.outcome("review")),
    );

    // `#` is escaped like every label character outside the plain set.
    expect(text).toContain('  root_ifFalse["decision #35;1"]');
  });

  it("escapes hostile outcome strings in stadiums and the terminal", () => {
    const hostile = defineOutcomes(['x"]) --> evil', "ok"], { onError: "ok" });
    const decide: Decision<App, 'x"]) --> evil' | "ok"> = () =>
      hostile.outcome("ok");
    const text = toMermaid(hostile.ifElse(above(50), 'x"]) --> evil', decide));

    expect(text).toContain('  root_ifTrue(["x#34;#93;#41; --#62; evil"])');
    expect(text).toContain('  outcome(["x#34;#93;#41; --#62; evil / ok"])');
  });

  it("draws a toolkit decision inside a rule pipeline as one box", () => {
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const pipeline = pipeRules([
      passing.ifElse(() => true, "passed", "passed"),
    ]);

    expect(toMermaid(pipeline)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root_steps_0["rule #35;1"]',
        "  passed([passed])",
        "  input --> root_steps_0",
        "  root_steps_0 --> passed",
      ].join("\n"),
    );
  });

  it("draws a named toolkit root as a box ending at the outcome-set terminal", () => {
    expect(toMermaid(named("Credit policy", affordability))).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root["Credit policy"]',
        '  outcome(["declined / review / approved"])',
        "  input --> root",
        "  root --> outcome",
      ].join("\n"),
    );
  });

  it("draws a named hand-written decision as a rule diagram", () => {
    expect(toMermaid(named("Bureau", bureauScore))).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root["Bureau"]',
        "  passed([passed])",
        "  input --> root",
        "  root --> passed",
      ].join("\n"),
    );
  });

  it("leaves rule ifElse diagrams as they were", () => {
    const rule = ifElse(
      above(50),
      named("decline", () => pass()),
      named("approve", () => pass()),
    );

    expect(toMermaid(rule)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"debt to income above 50#37;"}',
        '  root_ifTrue["decline"]',
        '  root_ifFalse["approve"]',
        "  passed([passed])",
        "  input --> root",
        '  root -->|"yes"| root_ifTrue',
        '  root -->|"no"| root_ifFalse',
        "  root_ifTrue --> passed",
        "  root_ifFalse --> passed",
      ].join("\n"),
    );
  });
});

describe("toMermaid on a raw Rule child of a binary toolkit", () => {
  const paperwork = defineOutcomes(["failed", "passed"], {
    onError: "failed",
  });
  type Paperwork = "failed" | "passed";
  const hasForm: Rule<App> = named("has form", () => pass());
  const isSigned: Rule<App> = named("is signed", () => pass());
  const formDecision: Decision<App, Paperwork> = named("form", () =>
    paperwork.outcome("passed"),
  );
  const signedDecision: Decision<App, Paperwork> = named("signed", () =>
    paperwork.outcome("passed"),
  );

  it("maps a pipeRules side to passed and failed ends; a leaf side stays open", () => {
    const check = paperwork.ifElse(
      above(50),
      pipeRules([hasForm, isSigned]),
      hasForm,
    );

    expect(toMermaid(check)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"debt to income above 50#37;"}',
        '  root_ifTrue_steps_0["has form"]',
        '  root_ifTrue_steps_1["is signed"]',
        '  root_ifTrue_passed(["passed"])',
        '  root_ifTrue_failed(["failed"])',
        '  root_ifFalse["has form"]',
        '  outcome(["failed / passed"])',
        "  input --> root",
        '  root -->|"yes"| root_ifTrue_steps_0',
        "  root_ifTrue_steps_0 --> root_ifTrue_steps_1",
        '  root_ifTrue_steps_1 -->|"pass"| root_ifTrue_passed',
        '  root_ifTrue_steps_0 -.->|"fail"| root_ifTrue_failed',
        '  root_ifTrue_steps_1 -.->|"fail"| root_ifTrue_failed',
        '  root -->|"no"| root_ifFalse',
        "  root_ifFalse --> outcome",
      ].join("\n"),
    );
  });

  it("maps a decorated rule side, keeping its badge", () => {
    const timed = withTimeout<App, string, unknown>(hasForm, 50, "timeout");

    expect(toMermaid(paperwork.ifElse(above(50), timed, "passed"))).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"debt to income above 50#37;"}',
        '  root_ifTrue_rule["has form #9201; 50ms"]',
        '  root_ifTrue_passed(["passed"])',
        '  root_ifTrue_failed(["failed"])',
        '  root_ifFalse(["passed"])',
        "  input --> root",
        '  root -->|"yes"| root_ifTrue_rule',
        '  root_ifTrue_rule -->|"pass"| root_ifTrue_passed',
        '  root_ifTrue_rule -.->|"fail"| root_ifTrue_failed',
        '  root -->|"no"| root_ifFalse',
      ].join("\n"),
    );
  });

  it("maps a raw Rule default of a toolkit match, drawing no failed end for a tap", () => {
    const byKind = named(
      "claim kind",
      (claim: App & { kind: string }) => claim.kind,
    );
    const check = paperwork.match(
      byKind,
      { home: "passed" },
      tap(named("log", () => undefined)),
    );

    expect(toMermaid(check)).toBe(
      [
        "flowchart TD",
        "  input([input])",
        '  root{"claim kind"}',
        '  root_cases_0(["passed"])',
        '  root_default("log")',
        '  root_default_passed(["passed"])',
        "  input --> root",
        '  root -->|"home"| root_cases_0',
        '  root -->|"default"| root_default',
        '  root_default -->|"pass"| root_default_passed',
      ].join("\n"),
    );
  });

  describe("paired with a toolkit node of the same public shape", () => {
    it("draws a rule ifElse side mapped, a toolkit ifElse side open", () => {
      const ruleSide = ifElse(above(35), hasForm, isSigned);
      const toolkitSide = paperwork.ifElse(
        above(35),
        named("has form", formDecision),
        named("is signed", signedDecision),
      );
      const ruleParent = paperwork.ifElse(above(50), ruleSide, "failed");
      const toolkitParent = paperwork.ifElse(above(50), toolkitSide, "failed");

      expect(toGraph(ruleParent).root).toStrictEqual(
        toGraph(toolkitParent).root,
      );
      expect(toMermaid(ruleParent)).toBe(
        [
          "flowchart TD",
          "  input([input])",
          '  root{"debt to income above 50#37;"}',
          '  root_ifTrue{"debt to income above 35#37;"}',
          '  root_ifTrue_ifTrue["has form"]',
          '  root_ifTrue_ifFalse["is signed"]',
          '  root_ifTrue_passed(["passed"])',
          '  root_ifTrue_failed(["failed"])',
          '  root_ifFalse(["failed"])',
          "  input --> root",
          '  root -->|"yes"| root_ifTrue',
          '  root_ifTrue -->|"yes"| root_ifTrue_ifTrue',
          '  root_ifTrue -->|"no"| root_ifTrue_ifFalse',
          '  root_ifTrue_ifTrue -->|"pass"| root_ifTrue_passed',
          '  root_ifTrue_ifFalse -->|"pass"| root_ifTrue_passed',
          '  root_ifTrue_ifTrue -.->|"fail"| root_ifTrue_failed',
          '  root_ifTrue_ifFalse -.->|"fail"| root_ifTrue_failed',
          '  root -->|"no"| root_ifFalse',
        ].join("\n"),
      );
      expect(toMermaid(toolkitParent)).toBe(
        [
          "flowchart TD",
          "  input([input])",
          '  root{"debt to income above 50#37;"}',
          '  root_ifTrue{"debt to income above 35#37;"}',
          '  root_ifTrue_ifTrue["has form"]',
          '  root_ifTrue_ifFalse["is signed"]',
          '  root_ifFalse(["failed"])',
          '  outcome(["failed / passed"])',
          "  input --> root",
          '  root -->|"yes"| root_ifTrue',
          '  root_ifTrue -->|"yes"| root_ifTrue_ifTrue',
          '  root_ifTrue -->|"no"| root_ifTrue_ifFalse',
          '  root -->|"no"| root_ifFalse',
          "  root_ifTrue_ifTrue --> outcome",
          "  root_ifTrue_ifFalse --> outcome",
        ].join("\n"),
      );
    });

    it("draws a rule match case mapped, a toolkit match case open", () => {
      type Claim = App & { kind: string };
      const byKind = named("claim kind", (claim: Claim) => claim.kind);
      const ruleSide = match(byKind, { home: hasForm }, isSigned);
      const toolkitSide = paperwork.match(
        byKind,
        { home: named("has form", formDecision) },
        named("is signed", signedDecision),
      );
      const ruleParent = paperwork.match(byKind, { auto: ruleSide }, "failed");
      const toolkitParent = paperwork.match(
        byKind,
        { auto: toolkitSide },
        "failed",
      );

      expect(toGraph(ruleParent).root).toStrictEqual(
        toGraph(toolkitParent).root,
      );
      expect(toMermaid(ruleParent)).toBe(
        [
          "flowchart TD",
          "  input([input])",
          '  root{"claim kind"}',
          '  root_cases_0{"claim kind"}',
          '  root_cases_0_cases_0["has form"]',
          '  root_cases_0_default["is signed"]',
          '  root_cases_0_passed(["passed"])',
          '  root_cases_0_failed(["failed"])',
          '  root_default(["failed"])',
          "  input --> root",
          '  root -->|"auto"| root_cases_0',
          '  root_cases_0 -->|"home"| root_cases_0_cases_0',
          '  root_cases_0 -->|"default"| root_cases_0_default',
          '  root_cases_0_cases_0 -->|"pass"| root_cases_0_passed',
          '  root_cases_0_default -->|"pass"| root_cases_0_passed',
          '  root_cases_0_cases_0 -.->|"fail"| root_cases_0_failed',
          '  root_cases_0_default -.->|"fail"| root_cases_0_failed',
          '  root -->|"default"| root_default',
        ].join("\n"),
      );
      expect(toMermaid(toolkitParent)).toBe(
        [
          "flowchart TD",
          "  input([input])",
          '  root{"claim kind"}',
          '  root_cases_0{"claim kind"}',
          '  root_cases_0_cases_0["has form"]',
          '  root_cases_0_default["is signed"]',
          '  root_default(["failed"])',
          '  outcome(["failed / passed"])',
          "  input --> root",
          '  root -->|"auto"| root_cases_0',
          '  root_cases_0 -->|"home"| root_cases_0_cases_0',
          '  root_cases_0 -->|"default"| root_cases_0_default',
          '  root -->|"default"| root_default',
          "  root_cases_0_cases_0 --> outcome",
          "  root_cases_0_default --> outcome",
        ].join("\n"),
      );
    });
  });
});
