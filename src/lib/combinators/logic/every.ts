import { prepareRuleExecution } from "../../composition/rule-execution";
import { attachNode } from "../../graph/node";
import type { CompositionOptions, Rule } from "../../types";

/**
 * Composes multiple rules into a single rule that runs them all and collects all errors.
 *
 * ## Caveats
 *
 * - Rules are executed in parallel (using Promise.all)
 * - A returned failure does not stop the other rules. In unsafe mode, a
 *   synchronous throw from a rule can stop later rules from starting
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error (defaults to string)
 * @template TContext - The type of the context object (optional)
 * @param rules - Array of rules to compose
 * @param options - Context cloning and error handling; see
 *   {@link CompositionOptions}
 * @returns A new rule that returns all errors from all failing rules
 * @example
 * const rule = every([
 *   validatePresence,
 *   validateEmail,
 *   validateUnique
 * ]);
 *
 * const result = await rule("invalid-email");
 * if (result.outcome === "failed") {
 *   console.log(result.error); // Array of all errors
 * }
 */
export const every = <TInput, TError = string, TContext = unknown>(
  rules: Rule<TInput, TError, TContext>[],
  options: CompositionOptions<TError> = {},
): Rule<TInput, TError[], TContext> => {
  return attachNode(prepareRuleExecution(rules, options, "parallelCollect"), {
    kind: "all",
    rules: [...rules],
  });
};
