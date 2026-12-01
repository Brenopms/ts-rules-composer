import { attachNode } from "../graph/node";
import type { CompositionOptions, Rule } from "../types";

import { prepareRuleExecution } from "./rule-execution";

/**
 * Composes multiple rules into a single rule that runs them in right-to-left order (fail-fast).
 * Stops at the first failure and returns the error.
 *
 * ## Caveats
 *
 * - Rules are executed from **right to left**
 * - Rules are executed sequentially (not in parallel)
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error (defaults to string)
 * @template TContext - The type of the context object (optional)
 * @param rules - Array of rules to compose
 * @param options - Context cloning and error handling; see
 *   {@link CompositionOptions}
 * @returns A new rule that composes all input rules
 *
 * @example
 * const rule = composeRules([
 *   finalCheck,
 *   normalizeInput,
 *   validateBase
 * ]);
 *
 * const result = await rule(input);
 */
export const composeRules = <TInput, TError = string, TContext = unknown>(
  rules: Rule<TInput, TError, TContext>[],
  options: CompositionOptions<TError> = {},
): Rule<TInput, TError, TContext> => {
  return attachNode(prepareRuleExecution(rules, options, "reverseFailFast"), {
    kind: "sequence",
    via: "composeRules",
    // Recorded in execution order: composeRules runs its array reversed.
    steps: [...rules].reverse(),
  });
};
