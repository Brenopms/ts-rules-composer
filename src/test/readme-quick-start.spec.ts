import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toMermaid } from "../lib/mermaid";
import { decideLoan } from "./helpers/loan-decision";

const readme = readFileSync(
  new URL("../../README.md", import.meta.url),
  "utf8",
);

/** The Mermaid blocks in the README, without their fences. */
const readmeDiagrams = () =>
  [...readme.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map((match) => match[1]);

describe("README Quick start: decisions", () => {
  it("shows the tested decision verbatim", () => {
    const source = readFileSync(
      new URL("./helpers/loan-decision.ts", import.meta.url),
      "utf8",
    );
    // The README shows the decision without `export`.
    const decision = source
      .slice(source.indexOf("type Loan"))
      .trimEnd()
      .replace(/^export /gm, "");

    expect(readme).toContain(decision);
  });

  it("gives the outcomes the README lists", async () => {
    expect(await decideLoan({ debtToIncome: 0.2 })).toEqual({
      outcome: "approved",
    });
    expect(await decideLoan({ debtToIncome: 0.4 })).toEqual({
      outcome: "review",
    });
    expect(await decideLoan({ debtToIncome: 0.6 })).toEqual({
      outcome: "declined",
    });
  });

  it("is the diagram at the top of the README", () => {
    // The hero diagram is the README's first Mermaid block.
    expect(readmeDiagrams()[0]).toBe(toMermaid(decideLoan));
  });
});
