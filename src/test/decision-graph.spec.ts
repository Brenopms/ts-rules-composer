import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toMermaid } from "../lib/mermaid";
import {
  applicant,
  creditBureau,
  creditPolicy,
  fraudService,
  sanctionsService,
} from "./helpers/credit-policy";

/** The Mermaid blocks in the README, without their fences. */
const readmeDiagrams = () =>
  [
    ...readFileSync(
      new URL("../../README.md", import.meta.url),
      "utf8",
    ).matchAll(/```mermaid\n([\s\S]*?)\n```/g),
  ].map((match) => match[1]);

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

  it("is the diagram the README shows", () => {
    // The README copies this snapshot; the two must not drift apart.
    expect(readmeDiagrams()).toContain(
      toMermaid(creditPolicy, { maxLabelLength: 60 }),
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
