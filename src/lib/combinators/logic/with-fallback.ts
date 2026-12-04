import { attachNode } from "../../graph/node";
import { getNormalizedRules } from "../../helpers";
import type { Rule, RuleSafetyOptions } from "../../types";

/**
 * Creates a rule that falls back to an alternative rule if the main rule fails.
 * @template TInput - Input type
 * @template TError - Error type
 * @template TContext - Context type
 * @param mainRule - Primary rule to execute first
 * @param fallbackRule - Rule to execute if main rule fails
 * @param options - Error handling (see {@link RuleSafetyOptions}), plus
 *   `onlyFallbackOn`, which receives the main rule's error and returns `false`
 *   to keep that failure instead of running the fallback
 * @returns A new composite rule
 * @example
 * const rule = withFallback(
 *   premiumValidation,
 *   basicValidation,
 *   { onlyFallbackOn: err => err.code !== 'FATAL' }
 * );
 */
export const withFallback = <TInput, TError, TContext>(
  mainRule: Rule<TInput, TError, TContext>,
  fallbackRule: Rule<TInput, TError, TContext>,
  options: RuleSafetyOptions<TError> & {
    /**
     * Receives the main rule's failure payload, after any transformation
     * already applied (a caught failure's payload can differ from its
     * `caughtCause`); return `false` to keep that failure instead of running the
     * fallback. Without it, every failure runs the fallback, caught failures
     * included.
     */
    onlyFallbackOn?: (error: TError) => boolean;
  } = {},
): Rule<TInput, TError, TContext> => {
  return attachNode<Rule<TInput, TError, TContext>>(
    async (input: TInput, context?: TContext) => {
      const [mainSafeRule, fallbackSafeRule] = getNormalizedRules(
        [mainRule, fallbackRule],
        options,
      );
      const result = await mainSafeRule(input, context);
      if (
        result.outcome === "failed" &&
        (!options.onlyFallbackOn || options.onlyFallbackOn(result.error))
      ) {
        return fallbackSafeRule(input, context);
      }
      return result;
    },
    {
      kind: "fallback",
      main: mainRule,
      fallback: fallbackRule,
      ...(options.onlyFallbackOn ? { guard: options.onlyFallbackOn } : {}),
    },
  );
};
