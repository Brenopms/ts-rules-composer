import { attachNode } from "../graph/node";
import type { CompositionOptions, Rule } from "../types";

import { prepareRuleExecution } from "./rule-execution";

/**
 * Pipes multiple rules into a single rule that runs them sequentially (fail-fast).
 * Stops at the first failure and returns the error.
 *
 * ## Caveats
 *
 * - Rules are executed from left to right
 * - Rules are executed in sequence, not in parallel
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error (defaults to string)
 * @template TContext - The type of the context object (optional)
 * @param rules - Array of rules to compose
 * @param options - Context cloning and error handling; see
 *   {@link CompositionOptions}
 * @returns A new rule that pipes all input rules
 * @example
 * const rule = pipeRules([
 *   validateString,
 *   validateLength,
 *   validateFormat
 * ]);
 *
 * const result = await rule("test@example.com");
 */
export const pipeRules = <TInput, TError = string, TContext = unknown>(
  rules: Rule<TInput, TError, TContext>[],
  options: CompositionOptions<TError> = {},
): Rule<TInput, TError, TContext> => {
  return attachNode(prepareRuleExecution(rules, options, "forwardFailFast"), {
    kind: "sequence",
    via: "pipeRules",
    steps: [...rules],
  });
};
