import { attachNode } from "../../graph/node";
import type { Rule } from "../../types";
import { caughtFailure } from "../result/caught";

/**
 * Creates a rule that loads context lazily before execution.
 *
 * ## Caveats
 *
 * - Context loading failures, and throws or rejections from the rule, become
 *   caught failures. The `error` is the thrown `Error`'s message, or `"Context
 *   loading failed"` for any other value, and `caughtCause` is the thrown value
 * - The loader is called for every rule execution
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error
 * @template TContext - The type of the context object
 * @param loader - Function to load context from input
 * @param rule - Rule that requires the context
 * @returns A rule that loads context before execution
 * @example
 * const rule = withLazyContext(
 *   async (userId) => await loadUserContext(userId),
 *   validateUser
 * );
 */
export const withLazyContext = <TInput, TError, TContext>(
  loader: (input: TInput) => Promise<TContext> | TContext,
  rule: Rule<TInput, TError, TContext>,
): Rule<TInput, TError> => {
  return attachNode<Rule<TInput, TError>>(
    async (input: TInput) => {
      try {
        const context = await loader(input);
        return await rule(input, context);
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "Context loading failed";
        return caughtFailure(errorMessage as TError, error);
      }
    },
    { kind: "decorator", decorator: "lazyContext", rule, params: {} },
  );
};
