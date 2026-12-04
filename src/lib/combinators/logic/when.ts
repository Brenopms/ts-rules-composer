import { attachNode } from "../../graph/node";
import { getNormalizedRule } from "../../helpers";
import { pass } from "../../helpers/result/pass";
import type { Predicate } from "../../types";
import type { Rule } from "../../types/rule";
import type { SafetyOptions } from "../../types/safety-options";
import { withSafePredicate } from "../utility";

/**
 * Conditionally executes a rule based on a predicate.
 *
 * Like {@link ifElse} without an else rule.
 *
 * ## Caveats
 *
 * - The predicate can be async
 * - If predicate returns false, the rule automatically passes
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error (defaults to string)
 * @param predicate - Function that determines whether to execute the rule
 * @param rule - Rule to execute when predicate returns true
 * @param options - Error handling for the rule (see
 *   {@link RuleSafetyOptions}), plus `predicateErrorTransform`, which builds
 *   the error when the predicate throws, rejects or returns a non-boolean.
 *   Predicate failures are caught in both error handling modes
 * @returns A new rule that conditionally executes the input rule
 * @example
 * const rule = when(
 *   (user) => user.role === "admin",
 *   validateAdminPrivileges
 * );
 */
export const when = <TInput, TError = string, TContext = unknown>(
  predicate: Predicate<TInput, TContext>,
  rule: Rule<TInput, TError, TContext>,
  options?: SafetyOptions<TError>,
): Rule<TInput, TError, TContext> => {
  return attachNode(
    async (input: TInput, context?: TContext) => {
      const normalizedRule = getNormalizedRule(rule, options);
      const safePredicate = withSafePredicate<TInput, TError, TContext>(
        predicate,
        options?.predicateErrorTransform,
      );

      const safePredicateResult = await safePredicate(input, context);
      if (safePredicateResult.outcome === "failed") {
        // Already a rule failure: returned as is, so a caughtCause survives.
        return safePredicateResult;
      }

      return safePredicateResult.value
        ? normalizedRule(input, context)
        : pass();
    },
    { kind: "branch", test: predicate, ifTrue: rule },
  );
};
