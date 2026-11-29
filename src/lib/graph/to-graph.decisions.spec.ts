import { describe, expect, it, vi } from "vitest";
import {
  type Decision,
  defineOutcomes,
  fail,
  ifElse,
  named,
  pass,
  pipeRules,
  type Resolver,
  type Rule,
  withTimeout,
} from "../index";
import { attachNode, readNode } from "./node";
import { buildGraph, toGraph } from "./to-graph";

type App = { debtToIncome: number };

const credit = defineOutcomes(["declined", "review", "approved"], {
  onError: "review",
});

const above = (limit: number) =>
  named(
    `debt to income above ${limit}%`,
    (app: App) => app.debtToIncome > limit,
  );

/** An override whose `onError` changes after its first read, counting reads. */
const shiftingOverride = () => {
  const read = vi.fn();
  const override = {
    get onError() {
      read();
      return read.mock.calls.length === 1 ? "declined" : "approved";
    },
  } as { readonly onError: "declined" | "review" | "approved" };
  return { override, read };
};

describe("toGraph on a toolkit ifElse", () => {
  it("describes bare-string sides as outcome leaves under a branch", () => {
    const policy = credit.ifElse(above(50), "declined", "approved");

    expect(toGraph(policy)).toStrictEqual({
      version: 2,
      root: {
        id: "root",
        kind: "branch",
        test: "debt to income above 50%",
        ifTrue: { id: "root.ifTrue", kind: "outcome", outcome: "declined" },
        ifFalse: { id: "root.ifFalse", kind: "outcome", outcome: "approved" },
      },
      outcomes: ["declined", "review", "approved"],
      onError: "review",
    });
  });

  it("nests branches with position-based ids", () => {
    const policy = credit.ifElse(
      above(50),
      "declined",
      credit.ifElse(above(35), "review", "approved"),
    );

    expect(toGraph(policy).root).toStrictEqual({
      id: "root",
      kind: "branch",
      test: "debt to income above 50%",
      ifTrue: { id: "root.ifTrue", kind: "outcome", outcome: "declined" },
      ifFalse: {
        id: "root.ifFalse",
        kind: "branch",
        test: "debt to income above 35%",
        ifTrue: {
          id: "root.ifFalse.ifTrue",
          kind: "outcome",
          outcome: "review",
        },
        ifFalse: {
          id: "root.ifFalse.ifFalse",
          kind: "outcome",
          outcome: "approved",
        },
      },
    });
  });

  it("keeps the toolkit's onError on the graph when the root overrides it", () => {
    const policy = credit.ifElse(above(50), "declined", "approved", {
      onError: "declined",
    });

    expect(toGraph(policy).onError).toBe("review");
  });

  it("records a local onError override on the raw node only", () => {
    const overridden = credit.ifElse(above(50), "declined", "approved", {
      onError: "declined",
    });
    const plain = credit.ifElse(above(50), "declined", "approved");

    expect(readNode(overridden)).toMatchObject({
      decision: { onError: "review", localOnError: "declined" },
    });
    expect(readNode(plain)).not.toHaveProperty("decision.localOnError");
  });

  it("records an explicit override equal to the toolkit default", () => {
    const policy = credit.ifElse(above(50), "declined", "approved", {
      onError: "review",
    });

    expect(readNode(policy)).toMatchObject({
      decision: { onError: "review", localOnError: "review" },
    });
    expect(toGraph(policy).onError).toBe("review");
  });

  it("reads the override once, for both the run and the raw node", async () => {
    const { override, read } = shiftingOverride();
    const policy = credit.ifElse(
      () => {
        throw new Error("predicate down");
      },
      "approved",
      "approved",
      override,
    );

    expect(await policy({ debtToIncome: 0 })).toEqual({ outcome: "declined" });
    expect(readNode(policy)).toMatchObject({
      decision: { localOnError: "declined" },
    });
    expect(toGraph(policy).onError).toBe("review");
    expect(read).toHaveBeenCalledOnce();
  });

  it("gives a rule root neither outcomes nor onError", () => {
    const graph = toGraph(
      ifElse(
        above(50),
        () => pass(),
        () => pass(),
      ),
    );

    expect(graph).not.toHaveProperty("outcomes");
    expect(graph).not.toHaveProperty("onError");
  });

  it("labels an unnamed decision side `decision #n`, sharing the rule counter", () => {
    const policy = credit.ifElse(
      (app: App) => app.debtToIncome > 50,
      () => credit.outcome("declined"),
      "approved",
    );

    expect(toGraph(policy).root).toMatchObject({
      test: "rule #1",
      ifTrue: { kind: "rule", label: "decision #2" },
    });
  });

  it("labels a named decision side by its name", () => {
    const bureauScore: Decision<App, "declined" | "review" | "approved"> = () =>
      credit.outcome("review");

    expect(
      toGraph(credit.ifElse(above(50), "declined", bureauScore)).root,
    ).toMatchObject({ ifFalse: { kind: "rule", label: "bureauScore" } });
  });

  it("keeps `rule #n` for unnamed leaves of a rule ifElse", () => {
    const rule = ifElse(
      (app: App) => app.debtToIncome > 50,
      () => pass(),
      () => pass(),
    );

    expect(toGraph(rule).root).toMatchObject({
      test: "rule #1",
      ifTrue: { label: "rule #2" },
      ifFalse: { label: "rule #3" },
    });
  });

  it("labels an unknown node kind in decision position `decision #n`", () => {
    // Another package version may attach a kind this one does not know.
    const future = attachNode(() => credit.outcome("review"), {
      kind: "mystery",
    } as never);
    const policy = credit.ifElse(
      (app: App) => app.debtToIncome > 50,
      future,
      "approved",
    );

    expect(toGraph(policy).root).toMatchObject({
      test: "rule #1",
      ifTrue: { kind: "rule", label: "decision #2" },
    });
  });

  it("never runs the predicate or the decisions", () => {
    const test = vi.fn((app: App) => app.debtToIncome > 50);
    const decide = vi.fn(() => credit.outcome("review"));
    toGraph(credit.ifElse(test, decide, credit.ifElse(test, "review", decide)));

    expect(test).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
  });
});

describe("toGraph on a toolkit match", () => {
  type Applicant = { employment: string };
  const byEmployment = named("employment", (app: Applicant) => app.employment);
  const bureauScore: Decision<
    Applicant,
    "declined" | "review" | "approved"
  > = () => credit.outcome("review");

  it("describes outcome cases, decision cases and the default under a switch", () => {
    const employment = credit.match(
      byEmployment,
      { employed: "approved", contractor: bureauScore, unemployed: "declined" },
      "review",
    );

    expect(toGraph(employment)).toStrictEqual({
      version: 2,
      root: {
        id: "root",
        kind: "switch",
        selector: "employment",
        cases: [
          {
            key: "employed",
            node: { id: "root.cases.0", kind: "outcome", outcome: "approved" },
          },
          {
            key: "contractor",
            node: { id: "root.cases.1", kind: "rule", label: "bureauScore" },
          },
          {
            key: "unemployed",
            node: { id: "root.cases.2", kind: "outcome", outcome: "declined" },
          },
        ],
        default: { id: "root.default", kind: "outcome", outcome: "review" },
      },
      outcomes: ["declined", "review", "approved"],
      onError: "review",
    });
  });

  it("always records the default, even with no cases", () => {
    const root = toGraph(credit.match(byEmployment, {}, bureauScore)).root;

    expect(root).toStrictEqual({
      id: "root",
      kind: "switch",
      selector: "employment",
      cases: [],
      default: { id: "root.default", kind: "rule", label: "bureauScore" },
    });
  });

  it("labels unnamed cases and the default `decision #n`, the selector `rule #n`", () => {
    const employment = credit.match(
      (app: Applicant) => app.employment,
      // An inline arrow would take its key as its name; an array element has none.
      { employed: [() => credit.outcome("approved")][0] },
      () => credit.outcome("review"),
    );

    expect(toGraph(employment).root).toMatchObject({
      selector: "rule #1",
      cases: [{ node: { kind: "rule", label: "decision #2" } }],
      default: { kind: "rule", label: "decision #3" },
    });
  });

  it("keeps case keys in Reflect.ownKeys order, symbols as Symbol(desc)", () => {
    const vip = Symbol("vip");
    const tiers = credit.match(
      (app: Applicant) => app.employment,
      { b: "review", 2: "declined", [vip]: "approved", a: "approved" },
      "review",
    );
    const root = toGraph(tiers).root as { cases: { key: string }[] };

    expect(root.cases.map((entry) => entry.key)).toEqual([
      "2",
      "b",
      "a",
      "Symbol(vip)",
    ]);
  });

  it("keeps the toolkit's onError on the graph, the override on the raw node", () => {
    const overridden = credit.match(byEmployment, {}, "review", {
      onError: "declined",
    });

    expect(toGraph(overridden).onError).toBe("review");
    expect(readNode(overridden)).toMatchObject({
      decision: { onError: "review", localOnError: "declined" },
    });
    expect(
      readNode(credit.match(byEmployment, {}, "review")),
    ).not.toHaveProperty("decision.localOnError");
  });

  it("reads the override once, for both the run and the raw node", async () => {
    const { override, read } = shiftingOverride();
    const employment = credit.match(
      () => {
        throw new Error("accessor down");
      },
      {},
      "approved",
      override,
    );

    expect(await employment({})).toEqual({ outcome: "declined" });
    expect(readNode(employment)).toMatchObject({
      decision: { localOnError: "declined" },
    });
    expect(toGraph(employment).onError).toBe("review");
    expect(read).toHaveBeenCalledOnce();
  });

  it("lists a match and a nested toolkit node in decisionIds", () => {
    const employment = credit.match(
      byEmployment,
      {
        employed: credit.ifElse(
          (app: Applicant) => app.employment === "probation",
          "review",
          "approved",
        ),
      },
      "review",
    );

    expect([...buildGraph(employment).decisionIds]).toEqual([
      "root",
      "root.cases.0",
    ]);
  });

  it("keeps a toolkit match inside a rule pipeline a leaf", () => {
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const pipeline = pipeRules([passing.match(() => "a", {}, "passed")]);

    expect(toGraph(pipeline).root).toMatchObject({
      steps: [{ kind: "rule", label: "rule #1" }],
    });
  });

  it("never runs the accessor or the cases", () => {
    const accessor = vi.fn((app: Applicant) => app.employment);
    const decide = vi.fn(() => credit.outcome("review"));
    toGraph(credit.match(accessor, { employed: decide }, decide));

    expect(accessor).not.toHaveBeenCalled();
    expect(decide).not.toHaveBeenCalled();
  });

  describe("read-once capture", () => {
    it("reads a getter-backed case once, across construction, graph and run", async () => {
      const read = vi.fn(() => "approved" as const);
      const cases = {
        get employed() {
          return read();
        },
      };
      const employment = credit.match(byEmployment, cases, "review");
      const graph = toGraph(employment);

      expect(await employment({ employment: "employed" })).toEqual({
        outcome: "approved",
      });
      expect(graph.root).toMatchObject({
        cases: [{ key: "employed", node: { outcome: "approved" } }],
      });
      expect(read).toHaveBeenCalledOnce();
    });

    it("ignores a case replaced after construction, in the graph and a run", async () => {
      const cases: Record<string, "declined" | "review" | "approved"> = {
        employed: "approved",
      };
      const employment = credit.match(byEmployment, cases, "review");
      cases.employed = "declined";
      cases.unemployed = "declined";

      expect(toGraph(employment).root).toMatchObject({
        cases: [{ key: "employed", node: { outcome: "approved" } }],
      });
      expect(
        (toGraph(employment).root as { cases: unknown[] }).cases,
      ).toHaveLength(1);
      expect(await employment({ employment: "employed" })).toEqual({
        outcome: "approved",
      });
    });

    it("keeps the raw node's case table from changing which case runs", async () => {
      const employment = credit.match(
        byEmployment,
        { employed: "approved" },
        "review",
      );
      const node = readNode(employment) as { cases: Record<string, unknown> };

      expect(
        Reflect.set(node.cases, "employed", () => credit.outcome("declined")),
      ).toBe(false);
      expect(await employment({ employment: "employed" })).toEqual({
        outcome: "approved",
      });
    });
  });
});

describe("toGraph on a toolkit mapOutcome", () => {
  const hasIncome: Rule<App> = named("has income", (app: App) =>
    app.debtToIncome >= 0 ? pass() : fail("no income"),
  );
  const notSanctioned: Rule<App> = named("not sanctioned", () => pass());
  const checks = pipeRules([hasIncome, notSanctioned]);

  it("describes the rule's own graph with the resolved mapping", () => {
    expect(
      toGraph(credit.mapOutcome(checks, { failed: "declined" })),
    ).toStrictEqual({
      version: 2,
      root: {
        id: "root",
        kind: "mapOutcome",
        rule: {
          id: "root.rule",
          kind: "sequence",
          via: "pipeRules",
          steps: [
            { id: "root.rule.steps.0", kind: "rule", label: "has income" },
            { id: "root.rule.steps.1", kind: "rule", label: "not sanctioned" },
          ],
        },
        passed: "approved",
        failed: "declined",
      },
      outcomes: ["declined", "review", "approved"],
      onError: "review",
    });
  });

  it("keeps an explicit passed", () => {
    expect(
      toGraph(
        credit.mapOutcome(checks, { failed: "declined", passed: "review" }),
      ).root,
    ).toMatchObject({ passed: "review", failed: "declined" });
  });

  it("labels unnamed leaves of the rule `rule #n`", () => {
    const anonymous = [(_app: App) => pass()][0] as Rule<App>;

    expect(
      toGraph(credit.mapOutcome(anonymous, { failed: "declined" })).root,
    ).toMatchObject({ rule: { kind: "rule", label: "rule #1" } });
  });

  it("reads the override once, for both the run and the raw node", async () => {
    const { override, read } = shiftingOverride();
    const decide = credit.mapOutcome(
      () => {
        throw new Error("rule down");
      },
      { failed: "approved" },
      override,
    );

    expect(await decide({ debtToIncome: 0 })).toEqual({ outcome: "declined" });
    expect(readNode(decide)).toMatchObject({
      decision: { onError: "review", localOnError: "declined" },
    });
    expect(toGraph(decide).onError).toBe("review");
    expect(read).toHaveBeenCalledOnce();
  });

  it("lists a mapOutcome in decisionIds", () => {
    const policy = credit.ifElse(
      above(50),
      "declined",
      credit.mapOutcome(checks, { failed: "review" }),
    );

    expect([...buildGraph(policy).decisionIds]).toEqual([
      "root",
      "root.ifFalse",
    ]);
  });

  it("keeps a toolkit mapOutcome inside a rule pipeline a leaf", () => {
    // A toolkit whose outcomes are all rule outcomes type-checks as a Rule.
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const pipeline = pipeRules([
      passing.mapOutcome(checks, { failed: "passed" }),
    ]);

    expect(toGraph(pipeline).root).toMatchObject({
      steps: [{ kind: "rule", label: "rule #1" }],
    });
  });

  it("keeps a toolkit step of the wrapped rule a leaf", () => {
    // A toolkit whose outcomes are all rule outcomes type-checks as a Rule.
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const pipeline = pipeRules([
      passing.mapOutcome(checks, { failed: "passed" }),
    ]);
    const { graph, decisionIds } = buildGraph(
      credit.mapOutcome(pipeline, { failed: "declined" }),
    );

    expect(graph.root).toStrictEqual({
      id: "root",
      kind: "mapOutcome",
      rule: {
        id: "root.rule",
        kind: "sequence",
        via: "pipeRules",
        steps: [{ id: "root.rule.steps.0", kind: "rule", label: "rule #1" }],
      },
      passed: "approved",
      failed: "declined",
    });
    expect([...decisionIds]).toEqual(["root"]);
  });

  it("keeps the tree of another toolkit's decision it wraps", () => {
    // The spec keeps the child tree in the JSON; G4b draws it as one box.
    const paperwork = defineOutcomes(["failed", "passed"], {
      onError: "failed",
    });
    const paperworkCheck = paperwork.ifElse(above(50), "failed", "passed");
    const { graph, decisionIds } = buildGraph(
      credit.mapOutcome(paperworkCheck, { failed: "declined" }),
    );

    expect(graph.root).toMatchObject({
      rule: {
        id: "root.rule",
        kind: "branch",
        test: "debt to income above 50%",
        ifTrue: { kind: "outcome", outcome: "failed" },
        ifFalse: { kind: "outcome", outcome: "passed" },
      },
    });
    expect([...decisionIds]).toEqual(["root", "root.rule"]);
  });

  it("keeps a toolkit step a leaf in a rule side of a binary toolkit", () => {
    const paperwork = defineOutcomes(["failed", "passed"], {
      onError: "failed",
    });
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const forms = pipeRules<App>([
      passing.ifElse(() => true, "passed", "passed"),
    ]);
    const { graph, decisionIds } = buildGraph(
      paperwork.ifElse(above(50), forms, "passed"),
    );

    expect(graph.root).toMatchObject({
      ifTrue: {
        id: "root.ifTrue",
        kind: "sequence",
        steps: [{ id: "root.ifTrue.steps.0", kind: "rule", label: "rule #1" }],
      },
    });
    expect([...decisionIds]).toEqual(["root"]);
  });

  it("labels the rule a decorator wraps in a binary toolkit side `rule #n`", () => {
    const paperwork = defineOutcomes(["failed", "passed"], {
      onError: "failed",
    });
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const timed = withTimeout<App, string, unknown>(
      passing.ifElse(() => true, "passed", "passed"),
      5,
      "timeout",
    );
    const { graph, decisionIds } = buildGraph(
      paperwork.ifElse(above(50), timed, "passed"),
    );

    expect(graph.root).toMatchObject({
      ifTrue: {
        id: "root.ifTrue",
        kind: "decorator",
        decorator: "timeout",
        rule: { id: "root.ifTrue.rule", kind: "rule", label: "rule #1" },
      },
    });
    expect([...decisionIds]).toEqual(["root"]);
  });

  it("never runs the rule", () => {
    const rule = vi.fn(() => pass());
    toGraph(credit.mapOutcome(rule, { failed: "declined" }));

    expect(rule).not.toHaveBeenCalled();
  });

  describe("read-once capture", () => {
    it("ignores a mapping changed after construction, in the graph and a run", async () => {
      const mapping: { failed: "declined" | "review" | "approved" } = {
        failed: "declined",
      };
      const decide = credit.mapOutcome(() => fail("no income"), mapping);
      mapping.failed = "approved";

      expect(toGraph(decide).root).toMatchObject({ failed: "declined" });
      expect(await decide({ debtToIncome: 0 })).toEqual({
        outcome: "declined",
      });
    });

    it("reads each mapping property once, across construction, graph and run", async () => {
      const read = vi.fn(() => "declined" as const);
      const mapping = {
        get failed() {
          return read();
        },
      };
      const decide = credit.mapOutcome(() => fail("no income"), mapping);
      const graph = toGraph(decide);

      expect(await decide({ debtToIncome: 0 })).toEqual({
        outcome: "declined",
      });
      expect(graph.root).toMatchObject({ failed: "declined" });
      expect(read).toHaveBeenCalledOnce();
    });
  });

  // The drawn `fail` edge is an unmarked "failed" from the wrapped callable
  // (spec review finding 1): not always a business failure.
  describe("the fail edge", () => {
    const mapping = { failed: "declined" } as const;

    it("is not taken by a marked failure: that gives the outer onError", async () => {
      const outage = pipeRules<App>([
        () => {
          throw new Error("bureau down");
        },
      ]);
      const decide = credit.mapOutcome(outage, mapping);

      expect(toGraph(decide).root).toMatchObject({ failed: "declined" });
      expect(await decide({ debtToIncome: 0 })).toEqual({ outcome: "review" });
    });

    it("is taken by a nested binary toolkit's outage, which is an unmarked failed", async () => {
      const paperwork = defineOutcomes(["failed", "passed"], {
        onError: "failed",
      });
      const paperworkCheck = paperwork.ifElse(
        () => {
          throw new Error("forms service down");
        },
        "passed",
        "passed",
      );
      const decide = credit.mapOutcome(paperworkCheck, mapping);

      expect(await paperworkCheck({ debtToIncome: 0 })).toEqual({
        outcome: "failed",
      });
      expect(await decide({ debtToIncome: 0 })).toEqual({
        outcome: "declined",
      });
    });
  });
});

describe("toGraph on a toolkit combine", () => {
  type Credit = "declined" | "review" | "approved";
  const affordability: Decision<App, Credit> = named("affordability", () =>
    credit.outcome("approved"),
  );
  const employment: Decision<App, Credit> = named("employment", () =>
    credit.outcome("review"),
  );

  it("describes a sequential precedence combine with stopsAt", () => {
    expect(toGraph(credit.combine([affordability, employment]))).toStrictEqual({
      version: 2,
      root: {
        id: "root",
        kind: "combine",
        mode: "sequential",
        resolver: "precedence",
        stopsAt: "declined",
        decisions: [
          { id: "root.decisions.0", kind: "rule", label: "affordability" },
          { id: "root.decisions.1", kind: "rule", label: "employment" },
        ],
      },
      outcomes: ["declined", "review", "approved"],
      onError: "review",
    });
  });

  it("classifies an explicit strongestWins as precedence", () => {
    const policy = credit.combine([affordability], {
      resolver: credit.resolvers.strongestWins,
    });

    expect(toGraph(policy).root).toMatchObject({
      resolver: "precedence",
      stopsAt: "declined",
    });
  });

  it("classifies runEveryCheck, with no stopsAt", () => {
    const root = toGraph(
      credit.combine([affordability], {
        resolver: credit.resolvers.runEveryCheck,
      }),
    ).root;

    expect(root).toMatchObject({ resolver: "runEveryCheck" });
    expect(root).not.toHaveProperty("stopsAt");
  });

  it("classifies an equivalent hand-written resolver as custom", () => {
    const { combine, isFinal } = credit.resolvers.strongestWins;
    const root = toGraph(
      credit.combine([affordability], { resolver: { combine, isFinal } }),
    ).root;

    expect(root).toMatchObject({ resolver: "custom" });
    expect(root).not.toHaveProperty("stopsAt");
  });

  it("describes combineAll as parallel, with no stopsAt", () => {
    const root = toGraph(credit.combineAll([affordability, employment])).root;

    expect(root).toMatchObject({
      kind: "combine",
      mode: "parallel",
      resolver: "precedence",
    });
    expect(root).not.toHaveProperty("stopsAt");
  });

  it("classifies combineAll resolvers by identity", () => {
    const resolverOf = (resolver: Pick<Resolver<Credit>, "combine">) =>
      toGraph(credit.combineAll([affordability], { resolver })).root;

    expect(resolverOf(credit.resolvers.strongestWins)).toMatchObject({
      resolver: "precedence",
    });
    expect(resolverOf(credit.resolvers.runEveryCheck)).toMatchObject({
      resolver: "runEveryCheck",
    });
    expect(
      resolverOf({ combine: credit.resolvers.strongestWins.combine }),
    ).toMatchObject({ resolver: "custom" });
  });

  it("reads options.resolver once, for both the run and the graph", async () => {
    const read = vi.fn(() => credit.resolvers.runEveryCheck);
    const options = {
      get resolver() {
        return read();
      },
    };
    const policy = credit.combine([affordability], options);

    expect(toGraph(policy).root).toMatchObject({ resolver: "runEveryCheck" });
    expect(await policy({ debtToIncome: 0 })).toEqual({ outcome: "approved" });
    expect(read).toHaveBeenCalledOnce();
  });

  it("reads the override once, for both the run and the raw node", async () => {
    const { override, read } = shiftingOverride();
    const policy = credit.combine(
      [
        () => {
          throw new Error("bureau down");
        },
      ],
      override,
    );

    expect(await policy({ debtToIncome: 0 })).toEqual({ outcome: "declined" });
    expect(readNode(policy)).toMatchObject({
      decision: { onError: "review", localOnError: "declined" },
    });
    expect(toGraph(policy).onError).toBe("review");
    expect(read).toHaveBeenCalledOnce();
  });

  it("labels unnamed children `decision #n`", () => {
    const policy = credit.combine([
      () => credit.outcome("review"),
      () => credit.outcome("approved"),
    ]);

    expect(toGraph(policy).root).toMatchObject({
      decisions: [{ label: "decision #1" }, { label: "decision #2" }],
    });
  });

  it("lists a combine and a nested toolkit child in decisionIds", () => {
    const policy = credit.combine([
      credit.ifElse(above(50), "declined", "approved"),
      employment,
    ]);
    const { graph, decisionIds } = buildGraph(policy);

    expect(graph.root).toMatchObject({
      decisions: [
        { id: "root.decisions.0", kind: "branch" },
        { id: "root.decisions.1", kind: "rule" },
      ],
    });
    expect([...decisionIds]).toEqual(["root", "root.decisions.0"]);
  });

  it("keeps a raw Rule child of a binary combine as a rule tree", () => {
    const paperwork = defineOutcomes(["failed", "passed"], {
      onError: "failed",
    });
    const forms = pipeRules<App>([named("has form", () => pass())]);
    const { graph, decisionIds } = buildGraph(paperwork.combine([forms]));

    expect(graph.root).toMatchObject({
      decisions: [
        {
          id: "root.decisions.0",
          kind: "sequence",
          steps: [{ kind: "rule", label: "has form" }],
        },
      ],
    });
    expect([...decisionIds]).toEqual(["root"]);
  });

  it("keeps a toolkit combine inside a rule pipeline a leaf", () => {
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const pipeline = pipeRules([
      passing.combine([() => passing.outcome("passed")]),
    ]);

    expect(toGraph(pipeline).root).toMatchObject({
      steps: [{ kind: "rule", label: "rule #1" }],
    });
  });

  it("keeps declaration order when the second child of a combineAll finishes first", async () => {
    const finished: string[] = [];
    const slow: Decision<App, Credit> = named("slow", async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      finished.push("slow");
      return credit.outcome("review");
    });
    const fast: Decision<App, Credit> = named("fast", async () => {
      finished.push("fast");
      return credit.outcome("approved");
    });
    const policy = credit.combineAll([slow, fast]);

    await policy({ debtToIncome: 0 });

    expect(finished).toEqual(["fast", "slow"]);
    expect(toGraph(policy).root).toMatchObject({
      decisions: [{ label: "slow" }, { label: "fast" }],
    });
  });

  it("never runs the children", () => {
    const child = vi.fn(() => credit.outcome("review"));
    toGraph(credit.combine([child]));
    toGraph(credit.combineAll([child]));

    expect(child).not.toHaveBeenCalled();
  });

  describe("read-once capture", () => {
    it("ignores children pushed or replaced after construction, in the graph and a run", async () => {
      const declining = vi.fn(() => credit.outcome("declined"));
      const children: Decision<App, Credit>[] = [employment];
      const policy = credit.combine(
        children as [Decision<App, Credit>, ...Decision<App, Credit>[]],
      );
      children.push(declining);
      children[0] = declining;

      expect(toGraph(policy).root).toMatchObject({
        decisions: [{ label: "employment" }],
      });
      expect(
        (toGraph(policy).root as { decisions: unknown[] }).decisions,
      ).toHaveLength(1);
      expect(await policy({ debtToIncome: 0 })).toEqual({ outcome: "review" });
      expect(declining).not.toHaveBeenCalled();
    });

    it.each(["combine", "combineAll"] as const)(
      "keeps the raw node's %s children from changing which child runs",
      async (builder) => {
        const declining = vi.fn(() => credit.outcome("declined"));
        const policy = credit[builder]([employment]);
        const node = readNode(policy) as { decisions: readonly unknown[] };

        expect(Reflect.set(node.decisions, 0, declining)).toBe(false);
        expect(await policy({ debtToIncome: 0 })).toEqual({
          outcome: "review",
        });
        expect(declining).not.toHaveBeenCalled();
      },
    );
  });
});

describe("toGraph on a named toolkit decision", () => {
  const policy = credit.ifElse(
    above(50),
    "declined",
    credit.ifElse(above(35), "review", "approved"),
  );

  it("describes a named toolkit root as a leaf with the toolkit's outcomes", () => {
    expect(toGraph(named("Credit policy", policy))).toStrictEqual({
      version: 2,
      root: { id: "root", kind: "rule", label: "Credit policy" },
      outcomes: ["declined", "review", "approved"],
      onError: "review",
    });
  });

  it("keeps the toolkit's onError when the named root overrides it", () => {
    const overridden = credit.ifElse(above(50), "declined", "approved", {
      onError: "declined",
    });

    expect(toGraph(named("Credit policy", overridden)).onError).toBe("review");
  });

  it("keeps the marker through nested named calls", () => {
    expect(toGraph(named("Outer", named("Inner", policy)))).toStrictEqual({
      version: 2,
      root: { id: "root", kind: "rule", label: "Outer" },
      outcomes: ["declined", "review", "approved"],
      onError: "review",
    });
  });

  it("still carries named params", () => {
    expect(
      toGraph(named("Credit policy", policy, { params: { limit: 50 } })).root,
    ).toStrictEqual({
      id: "root",
      kind: "rule",
      label: "Credit policy",
      params: { limit: 50 },
    });
  });

  it("gives a named rule or hand-written decision no outcomes", () => {
    const bureauScore: Decision<App, "declined" | "review" | "approved"> = () =>
      credit.outcome("review");
    const rule = ifElse(
      above(50),
      () => pass(),
      () => pass(),
    );

    expect(toGraph(named("Bureau", bureauScore))).not.toHaveProperty(
      "outcomes",
    );
    expect(toGraph(named("Rule", rule))).not.toHaveProperty("outcomes");
  });

  it("leaves a named toolkit child a leaf, outside decisionIds", () => {
    const outer = credit.ifElse(
      above(70),
      "declined",
      named("Affordability", policy),
    );
    const { graph, decisionIds } = buildGraph(outer);

    expect(graph.root).toMatchObject({
      ifFalse: { id: "root.ifFalse", kind: "rule", label: "Affordability" },
    });
    expect([...decisionIds]).toEqual(["root"]);
  });

  it("keeps a named root out of decisionIds", () => {
    // Only structured toolkit nodes are listed; a named leaf draws as a box.
    expect(buildGraph(named("Credit policy", policy)).decisionIds.size).toBe(0);
  });

  it("never runs the decision", () => {
    const test = vi.fn((app: App) => app.debtToIncome > 50);
    toGraph(
      named("Credit policy", credit.ifElse(test, "declined", "approved")),
    );

    expect(test).not.toHaveBeenCalled();
  });
});

describe("buildGraph (internal)", () => {
  it("returns the same graph as toGraph", () => {
    const policy = credit.ifElse(above(50), "declined", "approved");

    expect(buildGraph(policy).graph).toStrictEqual(toGraph(policy));
  });

  it("lists the ids of toolkit-built nodes in decisionIds", () => {
    const policy = credit.ifElse(
      above(50),
      "declined",
      credit.ifElse(above(35), "review", "approved"),
    );

    expect([...buildGraph(policy).decisionIds]).toEqual([
      "root",
      "root.ifFalse",
    ]);
  });

  it("keeps a toolkit decision inside a rule pipeline a leaf", () => {
    // A toolkit whose outcomes are all rule outcomes type-checks as a Rule.
    const passing = defineOutcomes(["passed"], { onError: "passed" });
    const pipeline = pipeRules([
      passing.ifElse(() => true, "passed", "passed"),
    ]);
    const { graph, decisionIds } = buildGraph(pipeline);

    expect(graph).toStrictEqual({
      version: 2,
      root: {
        id: "root",
        kind: "sequence",
        via: "pipeRules",
        steps: [{ id: "root.steps.0", kind: "rule", label: "rule #1" }],
      },
    });
    expect(decisionIds.size).toBe(0);
  });

  it("tells a rule side from a toolkit side of the same public shape only by decisionIds", () => {
    const paperwork = defineOutcomes(["failed", "passed"], {
      onError: "failed",
    });
    const decide: Decision<App, "failed" | "passed"> = () =>
      paperwork.outcome("passed");
    const ruleParent = paperwork.ifElse(
      above(50),
      ifElse(
        above(35),
        named("a", () => pass()),
        named("b", () => pass()),
      ),
      "failed",
    );
    const toolkitParent = paperwork.ifElse(
      above(50),
      paperwork.ifElse(above(35), named("a", decide), named("b", decide)),
      "failed",
    );

    expect(buildGraph(ruleParent).graph).toStrictEqual(
      buildGraph(toolkitParent).graph,
    );
    expect([...buildGraph(ruleParent).decisionIds]).toEqual(["root"]);
    expect([...buildGraph(toolkitParent).decisionIds]).toEqual([
      "root",
      "root.ifTrue",
    ]);
  });

  it("lists no ids for a rule ifElse with the same shape", () => {
    const rule = ifElse(
      above(50),
      () => pass(),
      () => pass(),
    );

    expect(buildGraph(rule).decisionIds.size).toBe(0);
  });
});
