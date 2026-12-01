import { caughtFailure } from "../../helpers/result/caught";
import type { Predicate, PredicateResult, PredicateSafe } from "../../types";

/**
 * Wraps a predicate function with error handling and type safety.
 *
 * ## Caveats
 *
 * - Catches both synchronous throws and Promise rejections
 * - Returns a failed result, with a `caughtCause`, when the predicate throws,
 *   rejects or returns a non-boolean (including `null` and `undefined`)
 * - The default transform returns a thrown object (including an `Error`)
 *   unchanged, and turns any other thrown value into a string
 * - If `errorTransform` throws while it handles a thrown value, the returned
 *   promise rejects
 *
 * @template TInput - The input type
 * @template TError - The error type (defaults to string)
 * @template TContext - The context type
 * @param predicate - The predicate function to wrap
 * @param errorTransform - Optional function to transform errors
 * @returns A safe predicate that returns a failed result instead of throwing
 *
 * @example
 * const safePredicate = withSafePredicate(
 *   (input: string) => input.length > 5,
 *   (err) => `Predicate failed: ${String(err)}`
 * );
 */
export const withSafePredicate = <TInput, TError = string, TContext = unknown>(
  predicate: Predicate<TInput, TContext>,
  errorTransform: (error: unknown) => TError = (e) => {
    // Preserve object structure if TError is object-like
    if (typeof e === "object" && e !== null) {
      return e as TError;
    }
    // Default to string for primitives/errors
    return (e instanceof Error ? e.message : String(e)) as TError;
  },
): PredicateSafe<TInput, TError, TContext> => {
  // The diagnostic Error is the cause; a transform throwing here is caught
  // below like any other throw.
  const markNonBoolean = (result: unknown): PredicateResult<TError> => {
    const error = new Error(
      `Predicate must return boolean, got ${typeof result}`,
    );
    return caughtFailure(errorTransform(error), error);
  };

  return async (
    input: TInput,
    context?: TContext,
  ): Promise<PredicateResult<TError>> => {
    try {
      const result = await predicate(input, context);

      // Check if result is a boolean
      if (typeof result === "boolean") {
        return { outcome: "passed", value: result };
      }

      return markNonBoolean(result);
    } catch (error) {
      return caughtFailure(errorTransform(error), error);
    }
  };
};
