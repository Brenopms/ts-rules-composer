/**
 * Error handling options for the predicate of a conditional combinator.
 *
 * @template TError - The type of the error that will be caught and transformed
 * @interface
 *
 * @example
 * // Custom error transformation
 * const rule = ifElse(
 *   (user) => user.age >= 18,
 *   validateAdultAccount,
 *   validateMinorAccount,
 *   {
 *     predicateErrorTransform: (err) => ({
 *       code: 500,
 *       message: String(err)
 *     })
 *   }
 * );
 */
export type PredicateSafetyOptions<TError = unknown> = {
  /**
   * Builds the `error` of the failed result when the predicate throws, rejects
   * or returns a non-boolean. Without it, a thrown object (including an
   * `Error`) is used as is, and any other value becomes a string. Predicate
   * failures are caught in both error handling modes, and `errorTransform` does
   * not apply to them.
   */
  predicateErrorTransform?: (error: unknown) => TError;
};
