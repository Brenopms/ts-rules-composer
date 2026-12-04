import type { Prettify } from "./prettify";
import type { RuleSafetyOptions } from "./rule-safety-options";

/**
 * Options for the functions that compose a list of rules into one rule.
 *
 * ## Caveats
 *
 * - All the rules in one call of the composed rule share the same clone.
 * - JSON cloning keeps only what JSON can hold: a `Date` becomes a string, a
 *   `Map` or `Set` becomes `{}`, and functions are dropped.
 * - A shallow clone drops the prototype, so a class instance loses its
 *   prototype methods.
 * - A context that JSON cloning cannot serialize, such as a circular reference
 *   or a `BigInt`, logs a warning and becomes `{}`.
 * - JSON and shallow cloning turn a falsy context, such as `undefined` or
 *   `null`, into `{}`. `structuredClone` leaves it unchanged.
 * - `structuredClone` throws on values it cannot copy, such as functions. The
 *   composed rule then rejects, even in safe mode.
 *
 * @template TError - The type of the error (defaults to string)
 * @interface
 */
export type CompositionOptions<TError = string> = Prettify<
  {
    /**
     * Whether to clone the context once per call of the composed rule.
     * Defaults to `false`, so rules receive the caller's own object.
     */
    cloneContext?: boolean;
    /**
     * How to clone the context when `cloneContext` is `true`:
     *
     * - `"json"` (default): a round trip through JSON
     * - `"shallow"`: copies the top level only, so nested objects stay shared
     * - `"structured"`: `structuredClone`, or JSON where it is not available
     */
    cloneStrategy?: "shallow" | "json" | "structured";
  } & RuleSafetyOptions<TError>
>;
