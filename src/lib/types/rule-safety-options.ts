/**
 * Error handling options for combinators that run other rules.
 *
 * @template TError - The type of the error that will be caught and transformed (when safe)
 * @interface
 * @example
 * // Basic usage with default safe handling
 * const rule = every([rule1, rule2], { errorHandlingMode: "safe" });
 *
 * @example
 * // Unsafe mode for performance
 * const rule = every([rule1, rule2], { errorHandlingMode: "unsafe" });
 *
 * @example
 * // Custom error transformation
 * const rule = every([rule1, rule2], {
 *   errorHandlingMode: "safe",
 *   errorTransform: (err) => ({
 *     code: 500,
 *     message: String(err)
 *   })
 * });
 */
export type RuleSafetyOptions<TError = unknown> =
  | {
      /**
       * What happens when a rule throws or rejects. `"safe"` (default) turns it
       * into a failed result that keeps the thrown value as `caughtCause`.
       * `"unsafe"` lets it propagate.
       */
      errorHandlingMode?: "safe";
      /**
       * Builds the `error` of a caught failure from the thrown value, or from
       * the `Error` created for a rule that returns an invalid result. Without
       * it, a thrown object (including an `Error`) is used as is, and any other
       * value becomes a string. Not allowed with
       * `errorHandlingMode: "unsafe"`, where it would never run.
       */
      errorTransform?: (error: unknown) => TError;
    }
  | {
      errorHandlingMode: "unsafe";
      errorTransform?: never;
    };
