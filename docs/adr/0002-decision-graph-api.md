# ADR 0002: Decision graph API

- **Status:** Accepted
- **Date:** 2026-11-28
- **Scope:** `toGraph` (`src/lib/graph/`), `toMermaid` (`src/lib/mermaid/`),
  and the graph nodes the `defineOutcomes` toolkit records

## Context

2.0 makes decisions visible. `toGraph` describes a decision built with a
`defineOutcomes` toolkit, and `toMermaid` draws it with its outcomes as end
nodes. Both describe without running anything.

The graph format is public: `RuleGraph` and `GraphNode` are exported, and
`GraphNode` is a closed union that consumers can switch over. Once 2.0.0 is
published, removing a node kind, renaming a field or changing what a field
means breaks those consumers. Adding an optional field does not.

This ADR records only the choices that are hard to undo after 2.0.0. The
drawing details (labels, titles, edge order) can change in a minor release
and live in `docs/specs/SPEC-decision-graph.md`.

## Decision

### 1. Decision branches reuse `branch` and `switch`

A toolkit `ifElse` records a `branch` node and a toolkit `match` a `switch`
node, with the same public shape as the rule combinators' nodes. Only three
kinds are new:

| Kind | Records |
|---|---|
| `outcome` | A bare-string branch or case, such as `"review"`: a constant outcome where the path ends. |
| `mapOutcome` | The wrapped rule, plus the resolved `passed` and `failed` outcomes (the `passed` default already applied). |
| `combine` | `mode` (`sequential` or `parallel`), `resolver` (`precedence`, `runEveryCheck` or `custom`, classified by identity), `stopsAt` (sequential precedence only) and the child decisions. |

A toolkit's `branch` and `switch` always have both sides and a default.

### 2. `toGraph` and `toMermaid` take a `Rule` or a `Decision`, as overloads

Each function has two overloads: the 1.x `Rule` signature, unchanged, and a
new one for `Decision<TInput, O, TContext>`. Both return the same types as
before (`RuleGraph`, `string`). The diagram type is decided at run time, by
the root: a node a toolkit built gives a decision diagram, anything else a
rule diagram.

### 3. The public JSON cannot reproduce the built-in diagram

`toMermaid` does not draw from `toGraph(...)`'s output. It uses an internal
builder that returns the same graph **plus** the ids of the nodes a toolkit
built (`decisionIds`). It needs them because two values can share one public
subtree but draw differently:

- a rule `ifElse` of two plain rules;
- a toolkit `ifElse` of two hand-written decisions.

Both give the same `branch` node. In the first, each side can pass or fail.
In the second, each side is an open exit to the decision's outcome. Inside a
binary toolkit (one that declares both `"passed"` and `"failed"`), a raw rule
child with recorded structure (a `pipeRules`, a rule `ifElse` and so on)
draws its `pass` and `fail` edges to `passed` / `failed` end nodes, and the
printer can only tell it apart from a toolkit node of the same shape by
`decisionIds`. A rule leaf with no recorded structure, plain or `named`,
draws as one box with an open exit, the same as a hand-written decision.

### 4. `version: 2`, `onError` recorded but not drawn, overrides kept internal

- Every `RuleGraph` is now `version: 2`, rule graphs included. The rendered
  Mermaid text carries no version, and rule diagrams are byte-for-byte the
  same as in 1.x.
- A decision graph also carries `outcomes` (declaration order) and
  `onError`: the toolkit's, even when the root combinator overrides it.
- `onError` is recorded but not drawn.
- A per-combinator `{ onError }` override is kept in the internal node data,
  not in the public `GraphNode`.

### Boxes are collapsed by default

A `named` decision, a hand-written decision, a toolkit decision inside a rule
pipeline and a decision from another toolkit under `mapOutcome` each draw as
one box. This is the **default** drawing, not a promise that these boxes stay
opaque. An opt-in expand option is a possible 2.x addition (see
`docs/ideas/expandable-diagram-boxes.md`, a local note that is not in the repo), and none of the four decisions
above rules it out.

## Consequences

- Consumers that already handle `branch` and `switch` read decision branches
  with no change. Code that switches over `GraphNode` kinds exhaustively must
  add `outcome`, `mapOutcome` and `combine`. That break ships inside 2.0.
- A 1.x caller of `toGraph(rule)` or `toMermaid(rule)` sees the same
  parameters and return types. The declarations changed form: the two
  `declare const` exports are now `declare function` overloads.
- A hand-written decision passed on its own is indistinguishable from a rule
  (nothing about its structure is recorded), so it renders as a rule diagram:
  a `passed` end, plus a `failed` end with `failEdges`. This is documented in
  the README.
- A renderer built on `toGraph` JSON can't tell a rule `ifElse` from a toolkit
  `ifElse` of hand-written decisions, so it can't redraw the built-in diagram
  exactly. Adding an optional public marker later would be additive, not
  breaking.
- `version: 2` on rule graphs breaks a reader that checks `version === 1`,
  even though rule graphs gained no new kinds.
- A local override never shows in the JSON. Adding it later as an optional
  field would be additive.

## Alternatives considered

- **New kinds for decision branches** (`decisionBranch`, `decisionSwitch`):
  rejected. The shape is the same as `branch` / `switch`, so every consumer
  would handle two kinds that differ only in name. Each kind is a permanent
  member of the closed union.
- **A public `decision: true` marker on `branch` / `switch`, or a
  `decisionIds` list on `RuleGraph`**: not taken for 2.0. It would let JSON
  consumers redraw the diagram exactly, but it commits the format to a field
  only the built-in printer needs today. It can be added later as an optional
  field without a break.
- **Drawing from the public JSON alone**: rejected. A raw rule child of a
  binary toolkit would lose its `fail` edges and `passed` / `failed` ends, so
  the diagram would be wrong.
- **Separate functions** (`decisionToGraph`, `decisionToMermaid`): rejected.
  Every `Rule` is a `Decision<TInput, "passed" | "failed">`, and a policy
  mixes the two, so callers would have to know which they hold. It also
  doubles the API for one concept.
- **One signature over `Rule | Decision`**: rejected. Overloads keep the 1.x
  `Rule` signature exactly as it was.
- **Keeping `version: 1` for rule graphs and using `2` only for decision
  graphs**: rejected. The version names the format, not what one graph
  happens to contain. A reader would have to accept both numbers for the same
  shapes.
- **Drawing `onError`**: rejected. Almost every node can resolve to it, so the
  diagram would get an extra edge from nearly every node. `failEdges` has no
  effect on diagrams of toolkit-built decisions for the same reason.
- **Recording overrides in the public `GraphNode`**: not taken for 2.0, for
  the same reason as the marker: it is easy to add later and hard to remove.
