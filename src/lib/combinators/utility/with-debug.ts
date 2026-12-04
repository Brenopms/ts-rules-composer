import { attachNode } from "../../graph/node";
import type { DebugOptions, Rule } from "../../types";

/**
 * Wraps a rule with debugging capabilities.
 *
 * ## Caveats
 *
 * - Debug callbacks are executed synchronously and may impact performance
 * - Errors thrown synchronously in callbacks propagate and can mask rule errors.
 *   Return values are not awaited, so an async callback's rejection is not
 *   handled (it does not propagate or reach `onError`)
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error
 * @template TContext - The type of the context object
 * @param rule - The rule to wrap with debug capabilities
 * @param options - Name and callbacks (see {@link DebugOptions}), or only the
 *   name as a string
 * @returns A new rule with debug capabilities
 * @example
 * const rule = withDebug(expensiveValidation, {
 *   name: "Expensive Validation",
 *   onStart: (input) => console.log(`Starting with input: ${input}`),
 *   onEnd: (input, result, ctx, meta) => {
 *     console.log(`Completed in ${meta?.duration}ms`);
 *   }
 * });
 */
export const withDebug = <TInput, TError, TContext>(
  rule: Rule<TInput, TError, TContext>,
  options: DebugOptions<TInput, TError, TContext> | string,
): Rule<TInput, TError, TContext> => {
  const config = typeof options === "string" ? { name: options } : options;

  return attachNode<Rule<TInput, TError, TContext>>(
    async (input, context) => {
      const startTime = performance.now();
      const ruleName = config.name || rule.name || "anonymous_rule";

      try {
        config.onStart?.(input, context);
        const result = await rule(input, context);
        const duration = performance.now() - startTime;

        config.onEnd?.(input, result, context, {
          ruleName,
          duration,
          startTime,
        });

        return result;
      } catch (error) {
        const duration = performance.now() - startTime;
        config.onError?.(error, input, context, duration);
        throw error; // Preserve original error throwing behavior
      }
    },
    {
      kind: "decorator",
      decorator: "debug",
      rule,
      params: config.name ? { name: config.name } : {},
    },
  );
};
