import type { RuleResult } from "./rule-result";

/**
 * Configuration options for debug functionality.
 *
 * @template TInput - The type of the input to validate
 * @template TError - The type of the error
 * @template TContext - The type of the context object
 * @interface
 */
export type DebugOptions<TInput, TError, TContext> = {
  /**
   * Name reported as `meta.ruleName` and shown in diagrams. Without it,
   * `meta.ruleName` is the wrapped function's name, or `"anonymous_rule"`.
   */
  name?: string;
  /** Called before rule execution */
  onStart?: (input: TInput, context?: TContext) => void;
  /**
   * Called when the rule returns a result, passed or failed. Not called when
   * the rule throws. `meta.duration` is in milliseconds.
   */
  onEnd?: (
    input: TInput,
    result: RuleResult<TError>,
    context?: TContext,
    meta?: {
      ruleName: string;
      duration: number;
      startTime: number;
    },
  ) => void;
  /**
   * Called when the rule, `onStart` or `onEnd` throws. The error is then
   * rethrown.
   */
  onError?: (
    error: unknown,
    input: TInput,
    context?: TContext,
    duration?: number,
  ) => void;
};
