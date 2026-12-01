import type { Decision, Rule } from "../types";
import { usableName } from "./labels";
import {
  type DecisionMarker,
  type Fn,
  type GraphNode,
  markerOf,
  type RuleGraph,
  readNode,
} from "./node";

/**
 * As a role: what an unlabelled leaf is called (a side of a toolkit node is a
 * decision). As a mode: whether a toolkit-built node is walked into
 * (`decision`) or kept a leaf (`rule`).
 */
type Role = "rule" | "decision";

/**
 * Where a function sits. `hint` is a label offered by an enclosing
 * `withDebug`: it names a leaf rule that has no explicit label, ahead of the
 * function's own name. `mode` holds only for this subtree: a rule combinator
 * walks its children in rule mode, a toolkit node in decision mode.
 */
type Place = { hint?: string; role?: Role; mode?: Role };

/**
 * Builds the public graph. Unlabelled functions get `rule #n` (`decision #n`
 * as a side of a toolkit node), numbered in depth-first order (a branch's
 * predicate before its sides) so that the same pipeline always yields the
 * same labels. Also collects the ids of toolkit-built nodes.
 */
const createBuilder = () => {
  let unlabelled = 0;
  const decisionIds = new Set<string>();
  const labelOf = (fn: Fn, explicit?: string, role: Role = "rule") =>
    explicit ?? usableName(fn) ?? `${role} #${++unlabelled}`;

  const build = (
    fn: Fn,
    id: string,
    { hint, role = "rule", mode = "rule" }: Place = {},
  ): GraphNode => {
    const raw = readNode(fn);
    const named = raw?.kind === "rule" ? raw : undefined;

    // Any function without a recorded structure is a leaf rule. So is a
    // toolkit-built node inside a rule subtree: rule diagrams stay as they were.
    if (!raw || named || (mode === "rule" && markerOf(raw))) {
      return {
        id,
        kind: "rule",
        label: labelOf(fn, named?.label ?? hint, role),
        ...(named?.params ? { params: { ...named.params } } : {}),
      };
    }

    switch (raw.kind) {
      case "sequence":
        return {
          id,
          kind: "sequence",
          via: raw.via,
          steps: raw.steps.map((step, index) =>
            build(step, `${id}.steps.${index}`),
          ),
        };
      case "branch": {
        const test = labelOf(raw.test, readLabel(raw.test));
        const side = sideRole(raw.decision);
        if (raw.decision) {
          decisionIds.add(id);
        }
        return {
          id,
          kind: "branch",
          test,
          ...(raw.ifTrue
            ? { ifTrue: build(raw.ifTrue, `${id}.ifTrue`, sidePlace(side)) }
            : {}),
          ...(raw.ifFalse
            ? { ifFalse: build(raw.ifFalse, `${id}.ifFalse`, sidePlace(side)) }
            : {}),
        };
      }
      case "outcome":
        return { id, kind: "outcome", outcome: raw.outcome };
      case "combine":
        decisionIds.add(id);
        return {
          id,
          kind: "combine",
          mode: raw.mode,
          resolver: raw.resolver,
          ...(raw.stopsAt === undefined ? {} : { stopsAt: raw.stopsAt }),
          decisions: raw.decisions.map((child, index) =>
            build(child, `${id}.decisions.${index}`, sidePlace("decision")),
          ),
        };
      case "mapOutcome":
        decisionIds.add(id);
        return {
          id,
          kind: "mapOutcome",
          // Walked in decision mode: a rule subtree switches back by itself,
          // and another toolkit's decision keeps its tree.
          rule: build(raw.rule, `${id}.rule`, { mode: "decision" }),
          passed: raw.passed,
          failed: raw.failed,
        };
      case "all":
      case "any":
        return {
          id,
          kind: raw.kind,
          rules: raw.rules.map((rule, index) =>
            build(rule, `${id}.rules.${index}`),
          ),
        };
      case "not":
        return { id, kind: "not", rule: build(raw.rule, `${id}.rule`) };
      case "fallback": {
        // Numbered in execution order: main, then the guard, then the fallback.
        const main = build(raw.main, `${id}.main`);
        const guard = raw.guard && labelOf(raw.guard, readLabel(raw.guard));
        return {
          id,
          kind: "fallback",
          main,
          ...(guard ? { guard } : {}),
          fallback: build(raw.fallback, `${id}.fallback`),
        };
      }
      case "field": {
        const getter = labelOf(raw.getter, readLabel(raw.getter));
        return {
          id,
          kind: "field",
          getter,
          rule: build(raw.rule, `${id}.rule`),
        };
      }
      case "effect":
        return {
          id,
          kind: "effect",
          label: labelOf(raw.effect, readLabel(raw.effect)),
        };
      case "decorator": {
        const debugName =
          raw.decorator === "debug" ? raw.params.name : undefined;
        return {
          id,
          kind: "decorator",
          decorator: raw.decorator,
          params: { ...raw.params },
          // The wrapped function is a rule: it takes the rule role, whatever the decorator's position.
          rule: build(raw.rule, `${id}.rule`, {
            hint: typeof debugName === "string" ? debugName : hint,
          }),
        };
      }
      case "switch": {
        const selector = labelOf(raw.selector, readLabel(raw.selector));
        const side = sideRole(raw.decision);
        if (raw.decision) {
          decisionIds.add(id);
        }
        return {
          id,
          kind: "switch",
          selector,
          cases: Reflect.ownKeys(raw.cases).map((key, index) => ({
            key: String(key),
            node: build(
              raw.cases[key] as Fn,
              `${id}.cases.${index}`,
              sidePlace(side),
            ),
          })),
          ...(raw.default
            ? {
                default: build(raw.default, `${id}.default`, sidePlace(side)),
              }
            : {}),
          ...(raw.defaultError === undefined
            ? {}
            : { defaultError: describeError(raw.defaultError) }),
        };
      }
      // The node key is shared, so another version of this package could have
      // attached a kind this one does not know: describe it as a leaf.
      default:
        return { id, kind: "rule", label: labelOf(fn, hint, role) };
    }
  };

  return { build, decisionIds };
};

const sideRole = (marker: DecisionMarker | undefined): Role =>
  marker ? "decision" : "rule";

/** A side of a toolkit node is a decision, walked in decision mode; a rule's side is neither. */
const sidePlace = (side: Role): Place => ({ role: side, mode: side });

/** The root's decision marker: present only for a toolkit-built root. */
const rootMarker = (fn: Fn) => markerOf(readNode(fn));

/**
 * The public graph plus the ids of toolkit-built nodes, which the printer
 * needs to draw a toolkit node apart from a rule node of the same shape.
 * Internal: not exported from the package.
 */
export const buildGraph = (
  fn: Fn,
): { graph: RuleGraph; decisionIds: ReadonlySet<string> } => {
  const marker = rootMarker(fn);
  const { build, decisionIds } = createBuilder();
  const root = build(fn, "root", { mode: marker ? "decision" : "rule" });
  const outcomes = marker
    ? { outcomes: [...marker.outcomes], onError: marker.onError }
    : {};
  return { graph: { version: 2, root, ...outcomes }, decisionIds };
};

/** Strings are shown as-is; anything else is never stringified (it could run user code). */
const describeError = (error: unknown) =>
  typeof error === "string" ? error : "custom error";

const readLabel = (fn: Fn) => {
  const raw = readNode(fn);
  return raw?.kind === "rule" ? raw.label : undefined;
};

/**
 * Describes a rule as a JSON-serializable graph, without running it.
 *
 * Rules built with this package's combinators are described structurally; any
 * other function (including your own wrappers) is a single leaf rule.
 *
 * ## Caveats
 *
 * - Nothing is executed: rules, predicates and accessors are never called.
 * - Anonymous functions are labelled `rule #n`; use `named` for a real name.
 *
 * @example
 * const graph = toGraph(pipeRules([hasItems, withinLimit]));
 * // { version: 2, root: { kind: "sequence", steps: [...] } }
 */
export function toGraph<TInput, TError, TContext>(
  rule: Rule<TInput, TError, TContext>,
): RuleGraph;
/**
 * Describes a decision as a JSON-serializable graph, without running it.
 *
 * ## Caveats
 *
 * - Nothing is executed: decisions, predicates and selectors are never called.
 *
 * @example
 * const graph = toGraph(credit.ifElse(isHighRisk, declined, approved));
 */
export function toGraph<TInput, O extends string, TContext>(
  decision: Decision<TInput, O, TContext>,
): RuleGraph;
export function toGraph(fn: Fn): RuleGraph {
  return buildGraph(fn).graph;
}
