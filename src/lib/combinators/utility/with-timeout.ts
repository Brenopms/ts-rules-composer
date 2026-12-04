import { attachNode, jsonNumber } from "../../graph/node";
import { getNormalizedRule } from "../../helpers";
import { caughtFailure } from "../../helpers/result/caught";
import type { Rule, RuleResult, RuleSafetyOptions } from "../../types";

/**
 * Wraps a rule with timeout functionality.
 *
 * ## Caveats
 *
 * - The original rule's execution isn't aborted when timeout occurs
 * - `timeoutError` is returned only if the rule has not finished in time. A rule
 *   that finishes first, passing or failing, keeps its own result
 * - A timeout failure is a caught failure (`caughtCause` = `timeoutError`), so
 *   decisions route it to `onError`
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error
 * @template TContext - The type of the context object
 * @param rule - The rule to wrap with timeout
 * @param timeoutMs - Timeout duration in milliseconds
 * @param timeoutError - Error to return if timeout occurs
 * @param options - Error handling; see {@link RuleSafetyOptions}
 * @returns A new rule that fails with timeoutError if execution takes longer than timeoutMs
 * @example
 * const rule = withTimeout(
 *   slowNetworkRequestRule,
 *   5000, // 5 seconds
 *   "Request timed out"
 * );
 */
export const withTimeout = <TInput, TError, TContext>(
  rule: Rule<TInput, TError, TContext>,
  timeoutMs: number,
  timeoutError: TError,
  options?: RuleSafetyOptions<TError>,
): Rule<TInput, TError, TContext> => {
  return attachNode<Rule<TInput, TError, TContext>>(
    async (input, context) => {
      const safeRule = getNormalizedRule(rule, options);
      const timeout = new Promise<RuleResult<TError>>((resolve) =>
        // A timeout is an outage, not a verdict: its payload is also its cause.
        setTimeout(
          () => resolve(caughtFailure(timeoutError, timeoutError)),
          timeoutMs,
        ),
      );
      return Promise.race([safeRule(input, context), timeout]);
    },
    {
      kind: "decorator",
      decorator: "timeout",
      rule,
      params: { ms: jsonNumber(timeoutMs) },
    },
  );
};
