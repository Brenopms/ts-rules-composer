---
status: implemented
date: 2026-11-26  # approval date not recorded in the spec; date of plan approval
superseded-by: []
---

# Spec: decision-graph (ts-rules-composer 2.0)

Status: **approved** (owner confirmed both open questions: README uses a
Mermaid code block; the root terminal is labelled with the declared outcome
set).

Module `decision-graph` of `SPEC-MAP-v2.md`. Depends on `decisions`.
Builds on the existing graph IR and printer (`src/lib/graph/`,
`src/lib/mermaid/`: `attachNode`, `toGraph`, `toMermaid`); their current
behavior still holds unless changed below.
Graph format changes are breaking and ship inside 2.0. Lands on `v2`.

An unapproved ADR 0002 draft was deleted (owner, 2026-11-26); a fresh ADR
0002 recording the hard-to-undo API choices is written in plan task G7. Spec-review decisions
(owner, 2026-11-26) are marked *(Spec review 2026-11-26.)*

## Objective
Make decision pipelines visible: `toGraph` describes them and `toMermaid`
draws them with **outcomes as end nodes**, so a credit policy renders as a
diagram a reviewer can check against the business rules. Snapshot the credit
policy's diagram from a test fixture and document Decisions in the README.

Success: `toMermaid(creditPolicy)` produces a correct, readable diagram;
existing rule diagrams are unchanged (only the graph JSON moves to
`version: 2`; rendered diagrams carry no version); the credit
policy's diagram is a reviewed snapshot from a test fixture, and the README
explains Decisions.

**Amended 2026-11-26 (owner):** no new example. The credit policy does not move
to `examples/`; it becomes a test fixture whose diagram is snapshotted, and the
README diagram is copied from that snapshot. `docs/specs/one-pagers/credit-approval.example.ts`
stays as a design note (gitignored at the time). Open Question 1 (`onErrorCaught` `info`)
moved out of this module (see Resolved Question 3).

## Assumptions (correct me now or I'll proceed)
1. **Decision ifElse/match reuse the `branch` and `switch` node kinds.** Their
   shape is the same; what differs is the children (outcome leaves) and that
   both sides / a default are always present. Three kinds are new:
   `outcome`, `combine` and `mapOutcome`.
2. **Outcome leaves are where a path ends.** A bare-string branch is drawn as
   a stadium node (`(["review"])`), one node per occurrence, and the path stops
   there. Decision diagrams have **no `passed`/`failed` terminals**.
3. **Inside `combine`, children's outcomes are not final**, so their ends
   connect to the combine's join node, drawn as `(("merge"))`; how it
   merges ("strongest wins", "custom resolver", …) goes in the subgraph
   title (assumption 4). *(Spec review 2026-11-26.)* In a toolkit-rooted diagram, any
   open exit at the top level (a `combine` join, or a hand-written decision
   used as a child) connects to one terminal labelled with the declared
   outcome set, e.g. `outcome(["declined / review / approved"])`. A
   hand-written decision alone at the root is a rule diagram (assumption 5).
   *(Corrected 2026-11-28, H2 review.)*
4. **Both `combine` modes use one shape** (a fork and a join, like `every`).
   The subgraph title tells them apart: `combine: strongest wins, in order,
   stops at declined` vs `combine: strongest wins, parallel`. In sequential
   mode the fork's edges are numbered `1`, `2`, … to show order.
5. **The diagram type is decided by the root.** If the root node was built by
   a decision combinator, the graph is a decision graph (`outcomes` present).
   A hand-written decision on its own (no recorded structure) is
   indistinguishable from a rule and renders as a rule diagram. That's the
   accepted degradation, documented, same as unnamed wrappers today.
   `named` over a toolkit-built decision keeps its decision marker, so a
   named toolkit root still renders as a decision (a box → the root
   `outcome` terminal), not as a rule leaf with `passed`/`failed`.
   *(Spec review 2026-11-26, finding 5, option B: plan task G2b.)*
6. **`onError` is recorded in the graph data but not drawn.** Every decision
   can resolve to it, so drawing it would add an edge from nearly every node.
   `failEdges` has no effect on decision diagrams (decisions never fail).
7. **`toGraph`/`toMermaid` gain an overload for `Decision`**, and the existing
   `Rule` signature stays exactly as it is. Both are `const` arrows today, so
   the overloads turn them into `function` declarations: the `.d.ts` snapshot
   shows `declare const` becoming two `declare function` overloads (same `Rule`
   parameters and return type), not a pure addition. *(Corrected 2026-11-26.)*
8. **`decisions/` may import `graph/node.ts`, and nothing else from `graph/`**
   (owner, 2026-11-26). The decision combinators attach their own nodes with
   `attachNode`. `node.ts` imports nothing, so this cannot create a cycle. ADR
   0001 and the module plan's boundary grep are amended to allow exactly
   `../graph/node`; `decisions/` still imports nothing from `combinators/`,
   `composition/`, `helpers/`, `mermaid/` or the rest of `graph/`.
   `define-outcomes.ts` classifies the resolver by identity against the
   toolkit's own `resolvers`, so the node records `precedence`,
   `runEveryCheck` or `custom` directly. It classifies **the reference read
   once** from `options.resolver` (the same read passed to
   `toResolver`/`toMerger`), never their output: for an explicit resolver
   those return a new wrapper object, which would always classify as
   `custom`, and a second read of `options.resolver` would run a getter twice
   (ADR 0001 read-once rule). A local `onError` override is recorded from the
   same validated read. The fold engines in `combine.ts` stay pure.
   *(Codex review 2026-11-26.)* `src/lib/graph/decisions-no-node.spec.ts`
   (which asserts no node today) is replaced by tests that the nodes exist.
9. **A raw Rule child draws like an implicit `mapOutcome`** (owner, 2026-11-26).
   A toolkit that declares **both** `"passed"` and `"failed"` (other labels
   allowed) accepts raw Rules as children (`paperwork.combine([hasClaimForm, …])`,
   a rule as an `ifElse` branch): a Rule can return either label, and every
   returned label is checked against the declared set. This assignability
   dates from SPEC-decisions (binary toolkits); Phase 7 added that a caught
   failure from such a child gives `onError`. When a decision combinator's child carries a **rule** node (any
   kind the rule combinators record: `sequence`, `all`, `not`, `decorator`, …),
   the printer draws the rule's structure, connects its pass exits with an
   edge `pass` to a `passed` stadium and its fail ports with an edge `fail` to
   a `failed` stadium, both ending ports, exactly like a `mapOutcome` whose
   mapping is the identity. A caught failure goes to `onError`, which is not
   drawn (assumption 6). A child with no recorded node, or only a `named`
   label (`kind: "rule"` leaf), is indistinguishable from a hand-written
   decision: a box whose exit is a non-ending port (to the join or the root
   terminal). No new `GraphNode` kind: the graph keeps the child's rule node.
10. **The printer knows which nodes a toolkit built, without changing the
    public JSON** (Codex review 2026-11-26). A rule `ifElse` of two plain
    functions and a toolkit `ifElse` of two hand-written decisions give the
    same public `branch` subtree, but assumption 9 draws them differently
    (`passed`/`failed` ends vs non-ending exits). So `toGraph` is built on an
    internal builder that returns the public graph **plus** the set of ids
    of the structured toolkit nodes it expands (a `named` toolkit leaf keeps
    the decision marker only so a decision root is detected, and its id is
    not in the set); `toMermaid` uses that
    internal builder, not the public `toGraph(...).root`. The public
    `GraphNode` `branch`/`switch` shapes stay unchanged. The same holds for
    `switch` (rule `match` vs toolkit `match`).

## Tech Stack
Same as `SPEC-decisions.md`: TypeScript 6 strict, Vitest 5 (inline/file
snapshots), Biome, tsdown (main entry + `./mermaid` subpath), attw + publint.

## Commands
```
Typecheck:   npm run typecheck
Unit tests:  npm test
Single file: npx vitest run src/lib/mermaid/to-mermaid.decisions.spec.ts
Update snap: npx vitest run -u <file>   # only for an intended diagram change
Lint/format: npm run check
Build:       npm run build
Dist tests:  npm run test:dist          # subpath + .d.ts snapshot
Full gate:   npm run typecheck && npm test && rm -rf dist && npm run build && CI=true npm run test:dist
             npm run check -- --max-diagnostics=none   # 0 errors; warnings baseline 27
```

## Project Structure
```
src/lib/graph/node.ts                 → RawNode + GraphNode: outcome, combine, mapOutcome;
                                         `outcomes` marker on decision branch/switch; RuleGraph v2
src/lib/graph/to-graph.ts             → build the new kinds; version 2; graph-level outcomes/onError;
                                         Decision overload
src/lib/decisions/*.ts                → attachNode calls in ifElse, match, combine, combineAll,
                                         mapOutcome, and on bare-string constant decisions
                                         (imports `../graph/node` only, assumption 8)
src/lib/graph/decisions-no-node.spec.ts → replaced: decision combinators attach nodes
docs/adr/0001-decisions-build-run-pipeline.md → import-boundary amendment (assumption 8)
src/lib/mermaid/to-mermaid.ts         → outcome leaves, combine fork/join, mapOutcome, root terminal;
                                         Decision overload
src/lib/graph/to-graph.decisions.spec.ts
src/lib/mermaid/to-mermaid.decisions.spec.ts
src/test/helpers/credit-policy.ts     → credit policy fixture (mocked services), exported
src/test/decision-graph.spec.ts       → uses the fixture: diagram snapshot + run check
README.md                             → "Decisions" section; "Diagrams" section mentions decisions
```

## Code Style
Existing printer conventions: one `draw*` function per node kind returning a
`Fragment`, labels always through `escapeLabel`, ids through `mermaidId`.
Outcome ends are ports marked as already ending:

```ts
type Port = { id: string; label?: string; ends?: true };

const drawOutcome = (node: NodeOf<"outcome">, { id, text }: Ctx): Fragment =>
  fragment({
    nodes: [`  ${id}(["${escapeLabel(text(node.outcome))}"])`],
    entry: id,
    exits: [{ id, ends: true }], // root: stops here; combine: joins
  });
```

## Specified behavior

### Graph IR (`node.ts`)
New public `GraphNode` members:
```ts
| { id: string; kind: "outcome"; outcome: string }
| {
    id: string;
    kind: "combine";
    mode: "sequential" | "parallel";
    resolver: "precedence" | "runEveryCheck" | "custom";
    /** Sequential + precedence only: the outcome that stops the run. */
    stopsAt?: string;
    decisions: GraphNode[];
  }
| { id: string; kind: "mapOutcome"; rule: GraphNode; passed: string; failed: string }
```
`branch` and `switch` nodes built by the toolkit are structurally the same
nodes as today (both sides / a default always present).

```ts
export type RuleGraph = {
  version: 2;
  root: GraphNode;
  /** Present only when the root was built by a decision combinator. Declaration order. */
  outcomes?: string[];
  /** Present with `outcomes`: the toolkit's onError. */
  onError?: string;
};
```
- Child ids follow the existing scheme: `${id}.decisions.${i}`, `${id}.rule`;
  branch/switch ids unchanged.
- The raw node of every toolkit-built combinator carries the toolkit's
  `outcomes` and `onError` (internal), which is how `toGraph` detects a
  decision root. Per-combinator `onError` overrides are recorded on that node's
  raw data only; they are not part of the public `GraphNode` (they stay
  internal in graph `version: 2`). `RuleGraph.onError` is always the
  toolkit's `onError`, even when the root combinator has a local override.
- `mapOutcome`'s `passed` is the resolved value (the default applied), so the
  graph never depends on knowing the default rule.
- Unknown kinds from another package version still degrade to a leaf rule
  (existing behavior).

### Mermaid (`to-mermaid.ts`)
- **Decision graph** (`outcomes` present): `input([input])` → body. Outcome
  leaves are stadium nodes and end their path. Ports that end without a known
  outcome connect to a single `outcome` terminal, drawn only if any such port
  exists, labelled with `outcomes` joined by ` / ` in declaration order and
  cut by `maxLabelLength` (e.g. `outcome(["declined / review / approved"])`).
  No `passed`/`failed` terminals. `failEdges` is ignored.
- **`branch`/`switch`** draw as today (diamond, `yes`/`no`, case keys,
  `default`).
- **`combine`**: subgraph with fork `(("fork"))` and join `(("merge"))`. Title:
  `combine: strongest wins`, `combine: strongest wins, runs every check` or
  `combine: custom resolver`, plus `, in order,
  stops at <stopsAt>` (sequential + precedence), `, in order` (sequential +
  `runEveryCheck` or custom), or `, parallel`. The resolver is classified by
  identity: no resolver or `toolkit.resolvers.strongestWins` → `precedence`;
  `toolkit.resolvers.runEveryCheck` → `runEveryCheck`; anything else (even an
  equivalent hand-written one) → `custom` (SPEC-decisions Resolved Question 7). Sequential fork edges are labelled with the
  1-based position. Every exit of every child, ending or not, connects to the
  join. The join's exit is a non-ending port.
- **`mapOutcome`**: the rule's box, an edge `pass` to a stadium node with
  `passed`, and an edge `fail` to a stadium node with `failed`. Both are
  ending ports. The `fail` edge means the wrapped callable returned an
  **unmarked** `"failed"` (no own `caughtCause`). A marked failure (or a
  throw) goes to the outer `onError`, which is not drawn (assumption 6). An
  unmarked `failed` is not always a business failure: a nested binary
  toolkit whose `onError` is `"failed"` turns its own outage into a fresh,
  unmarked `failed` (the insurance `paperworkCheck`), which takes this edge.
  *(Spec review 2026-11-26, finding 1.)*
- **Raw Rule child** of a decision combinator (assumption 9): drawn like a
  `mapOutcome` with mapping `passed → "passed"`, `failed → "failed"`.
- **Port labels and missing ports** (both `mapOutcome` and raw Rule children;
  Codex review 2026-11-26): a port that already has a label keeps it (the
  printer's `link` gives the port label precedence, so a `not` keeps its
  `yes`/`no`); unlabelled ports get `pass` / `fail`. A stadium no port reaches
  is not drawn (an empty `pipeRules` has no fail port, so no `failed` end).
  Diagrams show **structural** exits, not reachable ones: no reachability
  analysis is done, so `mapOutcome(not(tap(effect)))` draws both mapped
  stadiums although `tap` always passes (the same as rule diagrams today).
  *(Spec review 2026-11-26, finding 3.)*
- **`mapOutcome` over another toolkit's decision** draws the child as one opaque box with pass and fail edges to the mapped outcomes. Graph JSON retains the child tree.
  The box label is the label the inner root already has: a branch's `test`,
  a switch's `selector`, a combine's title (an `outcome`-leaf root cannot
  occur), through `escapeLabel` and `maxLabelLength`. *(Spec review
  2026-11-26, finding 6.)* A wrapped `mapOutcome` has no label of its own and
  uses `decision`. *(Owner, G4b; added 2026-11-28, H2 review.)*
- **Rule graph** (no `outcomes`): output identical to 1.x for every existing
  pipeline. The existing snapshots must not change.
- All new labels (outcome strings, titles) go through `escapeLabel` and
  `maxLabelLength` like every other label.

Expected shape for the affordability branch at the root (`%` is escaped as
`#37;` by `escapeLabel`; the rendered diagram shows `%`; corrected 2026-11-26):
```
flowchart TD
  input([input])
  root{"debt to income above 50#37;"}
  root_ifTrue(["declined"])
  root_ifFalse{"debt to income above 35#37;"}
  root_ifFalse_ifTrue(["review"])
  root_ifFalse_ifFalse(["approved"])
  input --> root
  root -->|"yes"| root_ifTrue
  root -->|"no"| root_ifFalse
  root_ifFalse -->|"yes"| root_ifFalse_ifTrue
  root_ifFalse -->|"no"| root_ifFalse_ifFalse
```

### Public signatures
```ts
export function toGraph<TInput, TError, TContext>(rule: Rule<TInput, TError, TContext>): RuleGraph; // unchanged
export function toGraph<TInput, O extends string, TContext>(decision: Decision<TInput, O, TContext>): RuleGraph;

export function toMermaid<TInput, TError, TContext>(rule: Rule<TInput, TError, TContext>, options?: MermaidOptions): string; // unchanged
export function toMermaid<TInput, O extends string, TContext>(decision: Decision<TInput, O, TContext>, options?: MermaidOptions): string;
```

### Credit fixture and README
- `src/test/helpers/credit-policy.ts`: the credit policy from
  `docs/specs/one-pagers/credit-approval.example.ts` as an exported fixture, services
  mocked with `vi.fn()`, updated to today's API and style (braced `if`s,
  Phase 7 wording). Predicates and hand-written decisions wrapped in
  `named(...)` where it makes the diagram readable. *(Moved out of the spec
  file in G7 so `readme-decisions.spec.ts` can share it; Checkpoint H.)*
- `src/test/decision-graph.spec.ts` uses that fixture. It asserts a snapshot
  of `toMermaid(creditPolicy, { maxLabelLength: 60 })` (wide enough for the
  combine title to show what stops the run), plus
  one run check that the fixture is a working policy (declined skips the paid
  bureau and fraud calls). No new file under `examples/`.
- README "Decisions" section: what a decision is, `defineOutcomes`, the
  toolkit members (`outcome`, `ifElse`, `match`, `combine`, `combineAll`,
  `mapOutcome`, `resolvers`), precedence and early stop, `onError` / `onErrorCaught`, Rules
  inside decisions via `mapOutcome` or a toolkit declaring both `passed` and
  `failed`, and the credit
  diagram as a ```` ```mermaid ```` code block copied from the reviewed
  snapshot (GitHub and typedoc render it; no image tooling). "Diagrams"
  section: one line that decision pipelines render with outcomes as end nodes.
- The README has no Decisions documentation yet (`defineOutcomes` appears only
  in the "Migrating from 1.x" table), so this section is the first user-facing
  guide to the API, not a short addition. *(Noted 2026-11-26.)*

## Testing Strategy
- **Graph first** (`to-graph.decisions.spec.ts`): each new kind; decision
  branch/switch with outcome leaves; `outcomes`/`onError` present only for
  decision roots; `mapOutcome` with defaulted `passed`; `stopsAt` only for
  sequential precedence; ids; nothing executed (spies on predicates,
  accessors, decisions stay uncalled); `version: 2` everywhere.
- **Printer** (`to-mermaid.decisions.spec.ts`), inline snapshots per shape:
  nested ifElse (the expected output above); match with default; combine in
  all title variants at a large `maxLabelLength` (full text), plus the default
  limit clipping a long title and a hostile `stopsAt` escaped; mapOutcome;
  three root cases (assumption 5): a hand-written decision **alone** renders
  as a rule diagram, the same decision **under a toolkit branch** reaches the
  `outcome` terminal labelled with the outcome set (and cut when longer than
  `maxLabelLength`), and a bare-string branch ends at its own stadium (an
  outcome leaf at the root is not reachable through the public API, since
  `toolkit.outcome()` returns a result; test it only as an internal renderer
  case if needed); combine inside branch and branch inside combine; paired
  snapshots of a rule `ifElse`/`match` vs a toolkit `ifElse`/`match` with the
  same public shape under a binary-toolkit parent (assumption 10); mapped
  edges on a `not` (keeps `yes`/`no`) and an empty `pipeRules` (no `failed`
  end); hostile outcome strings and titles escaped; `failEdges: true` changes
  nothing for decisions; a raw Rule child (`pipeRules` inside a binary
  `combine`, a rule as an `ifElse` branch) drawn with `pass`/`fail` edges to
  `passed`/`failed` ends; an unrecorded or `named` leaf child drawn as a box
  with a non-ending exit.
- **Regression:** `version: 1` appears only in `graph/to-graph.ts`,
  `graph/node.ts`, `graph/to-graph.spec.ts`, the `.d.ts` snapshot and the
  README "Diagrams" example (`README.md`, `toGraph(pipeline)` comment); those
  change to `2` together. Every Mermaid snapshot (the `mermaid/*.spec.ts` files and
  `src/test/pipeline-graph.spec.ts`) has no version and must not change at
  all. *(Corrected 2026-11-26.)*
- **Credit fixture:** `src/test/helpers/credit-policy.ts`, used by
  `src/test/decision-graph.spec.ts`, as above.
- **Dist:** `test:dist` imports `toMermaid` from the built `./mermaid` subpath
  and renders a small decision in ESM and CJS; `.d.ts` snapshot diff shows the
  new overloads and `GraphNode`/`RuleGraph` changes only (plus any type
  imports the Mermaid declaration needs, e.g. `Decision`). Also accepted at
  Checkpoint H (owner, 2026-11-28): the `CombineMode`/`ResolverClass`
  aliases, `Decision`/`DecisionResult` moved into the shared `rule-[hash]`
  chunk (same text), and the `toGraph` JSDoc example's `version: 2`.
- **Overloads:** both return `RuleGraph`/`string`, so a return-type test can't
  show which overload won. Instead: compile representative `Rule`, binary
  `Decision` and credit `Decision` calls for both exports (including the
  `.mts`/`.cts` consumer fixture in `test-dist/exports.spec.ts`), and check
  the `Rule`-first order directly in the declaration snapshot.

## Boundaries
- **Always:** branch off `v2`; graph tests before printer tests; keep the
  printer's escaping on every new label; full gate before each commit; review
  every snapshot diff line by line.
- **Ask first:** changing how existing rule diagrams look; adding a
  `MermaidOptions` field (e.g. drawing `onError`); exposing per-combinator
  `onError` overrides in the public graph; adding any dependency.
- **Never:** merge into `main`; execute user functions while building a graph
  or diagram; update existing snapshots beyond the version bump to make tests
  pass.

## Success Criteria
- [x] `GraphNode` has `outcome`, `combine`, `mapOutcome`; `RuleGraph` is
      `version: 2` with `outcomes`/`onError` for decision roots.
- [x] `toMermaid(creditPolicy, { maxLabelLength: 60 })` renders outcomes as
      end nodes, combine as a titled fork/merge, and matches its reviewed
      snapshot.
- [x] Existing rule diagrams unchanged (only `version` changed in graph
      snapshots).
- [x] Credit policy fixture in `src/test/helpers/credit-policy.ts`, used by
      `src/test/decision-graph.spec.ts` for its diagram snapshot and a run
      check that "declined skips paid calls".
- [x] README has the "Decisions" section with the rendered diagram.
- [x] `.d.ts` snapshot diff: `toGraph`/`toMermaid` as overloaded `function`
      declarations and the graph type changes only. Accepted extras (owner,
      Checkpoint H, 2026-11-28): the `CombineMode`/`ResolverClass` aliases,
      `Decision`/`DecisionResult` moved into the shared `rule-[hash]` chunk
      (same text), and the `toGraph` JSDoc example's `version: 2`.
- [x] `decisions/` imports only `types/` and `../graph/node` (amended boundary
      grep prints nothing); ADR 0001 amended.
- [x] Full gate green, including `test:dist` for the `./mermaid` subpath.

## Resolved Questions
1. The README shows the credit diagram as a Mermaid code block, copied from
   the reviewed snapshot.
2. The root `outcome` terminal is labelled with the declared outcome set,
   joined by ` / ` and cut by `maxLabelLength`.
3. **`onErrorCaught` `info` argument: moved out of this module** (owner,
   2026-11-26). Formerly Open Question 1 (friction 3 in
   `docs/specs/one-pagers/decisions-api-frictions.md`): should the hook get a second
   argument such as `{ combinator, onError }`? It goes to the error spec
   (`caught-error-type-contract.md`, a local note that is not in the repo), together with the planned
   per-execution trace. `rule-combinator-frictions.md` (local note, not in the repo) finding 6
   adds a case `{ combinator, onError }` cannot separate (two `mapOutcome`
   checks with the same `onError`). This module does not change the hook.

4. Cross-toolkit binary mappings draw an opaque box (Mermaid section), with
   the inner root's label (owner, spec review 2026-11-26).
5. **Unlabelled leaves in decision position are `decision #n`** (owner,
   2026-11-27; formerly plan open question 1). A leaf with no usable name that
   is a side of a toolkit `ifElse`, a case or default of a toolkit `match`, or
   a child of a `combine` is labelled `decision #n`; predicates, selectors,
   getters and every leaf in a rule diagram keep `rule #n`. One shared
   counter, depth-first, so numbers stay unique. Rule graphs are unchanged.
