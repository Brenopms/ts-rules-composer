---
status: approved
date: 2026-11-29
superseded-by: []
---

# Spec: Mintlify docs (ts-rules-composer)

Status: **approved** (owner, 2026-11-29). *Amended during planning, 2026-11-29: assumptions 4
and 5, the TypeDoc config file, the stage 2 warning baseline, and the long-lived `v2.1` branch.*

Source: `docs/specs/one-pagers/mintlify-docs.md` (direction approved 2026-11-29).

## Objective

Publish a Mintlify site that takes a TypeScript developer, or their coding agent, from first look
to correct production use, with a complete API reference generated from the source.

Readers: an evaluator, a new adopter writing a first policy, and AI coding agents. Adoption is the
README's job.

User stories:

1. As a new adopter, I build a working three-outcome decision in about 10 minutes without reading
   the source.
2. As an adopter going to production, I meet each trap (outages, retries, timeouts, cache keys) at
   the step where it applies.
3. As any reader, I can look up every export, its options and its caveats.
4. As a coding agent, I get the same facts from `llms.txt`, the site's MCP server and the shipped
   `.d.ts` files.

## Assumptions (correct me now or I'll proceed)

1. **Free Mintlify plan.** Pull request previews need a paid plan
   ([pricing](https://www.mintlify.com/pricing.md)), so review happens locally with `mint dev`.
2. **The site root is `docs-site/`.** `docs/` stays for ADRs, specs and idea notes.
3. **The site deploys from `main`**, so it describes `main`. Today `src/lib` equals `v2.0.0`.
4. **The source cleanup ships as a `feat` release (2.1.0).** It adds public type exports. Without a
   release, the site lists types that the npm package does not export, and published `.d.ts` files
   keep the old comments. Merging a `feat` commit to `main` publishes to npm. Comment-only pull
   requests are `docs:` commits, and the exports arrive last, so there is one release. Work
   collects on the long-lived `v2.1` branch, and the release happens when it merges into `main`.
5. **PR #85 (`docs/readme-rewrite`) lands first, in `v2.1`.** It holds the three `TODO` links this work
   replaces. Task branches start from `v2.1` and their pull
   requests target it.
6. **English only, one version, default `mint` theme.**
7. **"Review only" for snippets** includes the author running each tutorial step by hand once.
   Nothing in CI tests or type-checks the site's snippets.

## Tech Stack

- Mintlify, configured by `docs-site/docs.json`. Reference pages come from the
  [`sdk` navigation property](https://www.mintlify.com/docs/api-playground/sdk-reference-setup).
- Mintlify CLI: `mint@4.3.97`, run through `npx`. Not a dev dependency.
- TypeDoc `^0.28.20` (already a dev dependency), JSON output only.
- Node 24 (`.nvmrc`). The CLI docs require Node 20.17 or later and exclude Node 25. They say
  nothing about Node 26.

## Commands

```sh
# New
npm run docs:api          # typedoc --options typedoc/api.json
npm run docs:api:check    # npm run docs:api && git diff --exit-code -- docs-site/sdk-artifacts

# Site, run from docs-site/
npx mint@4.3.97 dev                           # local preview on port 3000
npx mint@4.3.97 validate                      # strict build
npx mint@4.3.97 broken-links --check-anchors

# Existing, all must stay green
npm run check && npm run typecheck && npm run build && npm run test:dist && npm test
```

`npm run generate-docs` is removed at switch over.

## Project Structure

```
docs-site/
  docs.json                  site config and navigation
  .mintignore                excludes sdk-artifacts/
  index.mdx                  introduction
  quickstart.mdx
  tutorial/rules.mdx
  tutorial/decisions.mdx
  tutorial/outages.mdx
  tutorial/production.mdx
  tutorial/diagrams.mdx
  reference/overview.mdx     "which tool do I reach for"
  sdk-artifacts/typedoc.json generated and committed, never edited by hand
typedoc/api.json             new, JSON output
typedoc/typedoc.json         old HTML config, removed at switch over
.github/workflows/test.yml   gains the freshness check
.github/workflows/docs.yml   removed at switch over
```

`package.json` `files` already limits the npm package to `dist/`, README, LICENSE and
`package.json`, so the site is not published to npm.

## Code Style

Options are documented on the type's fields, where TypeDoc, IDE hover and `.d.ts` readers all see
them. `@param options.x` lines are removed.

```ts
/** Options for {@link withMemoize}. */
export type WithMemoizeOptions<TError = string> = {
  /** How long a cached result stays valid, in milliseconds. */
  ttl?: number;
  /** Entry limit. The oldest inserted entry is evicted first. */
  maxSize?: number;
} & RuleSafetyOptions<TError>;
```

Pages are short MDX: a title and description, one idea per section, runnable `ts` blocks with their
imports, and a link to the reference instead of a repeated option table.

```mdx
---
title: "Outages are not a no"
description: "What a decision answers when a check breaks."
---

A check that throws or times out gives your `onError` outcome, never a silent decline.
```

Biome covers the TypeScript and `typedoc/*.json`. It does not cover `docs-site/`.

## Specified behavior

### Stage 1: preview spike

- `docs-site/` holds `docs.json`, `.mintignore` and the generated JSON from both entry points. No
  hand-written pages.
- Record in this spec what the preview shows for:
  - `@caveats` and `@example`
  - the overloads of `withRetry`
  - the `OutcomeToolkit` methods
  - the two module groups and their names
  - whether `source` resolves relative to `docs.json`
- The Mintlify docs do not say whether `mint dev` renders `sdk` pages. If it does not, the owner
  connects Mintlify and the spike is judged on the deployed default subdomain.
- Also confirm in the dashboard that the plan allows `sdk` pages and a subfolder site root. The
  docs name no plan for either.
- **Gate:** the owner looks at the result before stage 2. If the reference is unusable, stop and
  revise this spec. If only `@caveats` fails, stage 2 renames it to `@remarks`.

#### Spike findings (2026-11-30, `mint@4.3.97 dev`, Node 24)

Read from the Markdown version of each page in the local preview. The HTML layout was not
reviewed. *The `@remarks` fallback above does not work. The owner decides the fixes at the gate.*

| Question | Result |
|---|---|
| `mint dev` renders `sdk` pages | Yes, without login. All 52 export pages answer. |
| `source` resolution | `sdk-artifacts/typedoc.json` resolves from `docs-site/`. `.mintignore` on that folder does not block the build. |
| `@example` | Renders. All 39 exports that have one show it. |
| `@returns`, `@param` | Render. `@param options.x` lines are dropped. |
| `@caveats` | **Does not render** on any page. |
| `@remarks` instead | **Does not render** (tried on `withRetry`). |
| Caveats as text in the comment body | Renders, above the example. |
| `withRetry` overloads | All three signatures show. The parameter table merges them. |
| `OutcomeToolkit` | Methods show as properties with full descriptions and examples. |
| Object type aliases | **Render as `void`:** `DebugOptions`, `DecisionResult`, `Resolver`, `RuleGraph`, `MermaidOptions`. |
| `CompositionOptions` | Raw `Prettify<…>` expression, no field descriptions. |
| `RuleSafetyOptions` | Raw union expression, no field descriptions. |
| Inline options (`withMemoize`) | Raw type string. Field comments do not show. |
| Optional markers | **Lost inside inline types and function types:** `context`, `{ ttl; maxSize }` and toolkit `options` look required. Correct on top-level parameters and interface properties. |
| Type parameters | No generic list, defaults or `@template` text on pages. |
| Page subtitle | `OutcomeToolkit` loses a `{@link}` in its first paragraph. Eight exports have code or a link there. |
| Module groups | `index` and `mermaid`. Routes are `reference/api/<module>/<kind>/<name>`. |
| `llms.txt` | Not served by the local preview. Check on the live site. |

Fixes tried in a scratch copy:

- `@interface` on an option type gives a field list with descriptions. It fixed all five `void`
  pages and flattened `CompositionOptions` (an intersection with a union) into four fields. It is
  a comment tag, so TypeScript types do not change. It moves the page from `types/` to
  `interfaces/`.
- Declaring `MermaidOptions` as an `interface` also works.
- `@interface` must come **before** any `@example`. Placed after, it prints inside the example.
- `RuleSafetyOptions` (a union on its own) was not tried.
- `@module core` and `@module mermaid` rename the groups and routes.

#### Gate decisions (owner, 2026-11-30)

These replace the `@remarks` fallback and any conflicting text in stages 2 and 3.

1. The reference is accepted, with the fixes below.
2. Caveats move into the main comment text, under a "Caveats" heading. `@caveats` and `@warn` are
   removed, and `typedoc/api.json` stops declaring `@caveats`.
3. Every object type that has field comments carries `@interface`, before any `@example`. No
   exported type renders as `void`.
4. Missing optional markers in inline and function types, and missing generic type parameters,
   are accepted. The reference overview page says that `context` is optional and that signatures
   omit type parameters. No script rewrites the JSON.
5. The module names are `core` and `mermaid`.

### Stage 2: source cleanup

Baseline TypeDoc run on both entry points with `readme: "none"`: 66 warnings (29 unused
`@param`, mostly `options.x`; 27 unknown block tags; 10 referenced types not included). With
`validation.notDocumented`, a further 75 symbols lack comments (68 properties, 4 type aliases,
3 call signatures).

- Export `WithRetryOptions`, `SafetyOptions`, `CombineMode`, `ResolverClass`, `DecoratorName`,
  `Branch`, `Decisions` and `Override`. List `Prettify` and `Fn` as intentionally not exported.
- Give inline options a named, exported type where users pass them (for example `withMemoize` and
  `defineOutcomes`). The spike's output decides the full list, which the plan records.
- Document every export and every option field. Summaries are required for `RuleGraph`,
  `RetryOn`, `RetryStrategy`, `calculateDelay`, `getNormalizedRule`, `getNormalizedRules` and
  `MermaidOptions`.
- Remove claims found to be wrong while editing. For example, `pipeRules` caveats mention
  `options.shallowClone`, which is not an option.
- Name the two module groups with `@module`, using the names chosen in the spike.
- TypeDoc config: both entry points, JSON output, `disableSources`, `readme: "none"`, warnings as
  errors, `notDocumented` on.
- No runtime behavior changes. Only comments and type exports change.

`disableSources` and `readme: "none"` keep line numbers and README text out of the JSON. Two runs
on the same source gave identical files.

### Stage 3: pages

| Page | Must cover |
|---|---|
| Introduction | What it does, install, ESM and CommonJS, Node 22+, rule vs decision, when not to use it |
| Quickstart | One three-outcome decision, from install to output, in one file |
| Rules | `pass`/`fail`, `pipeRules` vs `every` vs `oneOf`, control flow, custom error types, a caught failure's `error` is the thrown value unless transformed |
| Decisions | First label is strongest, `combine` stops at it, `combineAll`, `mapOutcome` passes to the last label by default, rule `ifElse`/`match` vs toolkit `ifElse`/`match`, `runEveryCheck` |
| Outages | `caughtCause`, `onError` and per-check override, `onErrorCaught`, a real no still wins, decisions never throw, safe vs unsafe mode |
| Production | `withRetry` defaults retry real noes and replace the error with `MAX_RETRIES_EXCEEDED`; `withTimeout` does not cancel the call and decisions have no timeout; `withMemoize` keys and uncached outages; `withFallback` filtering; context, lazy context and cloning; `withDebug` callback errors propagate |
| Diagrams | The `/mermaid` entry point, `named`, options, `toGraph`, diagrams never run checks |
| Reference overview | Task-to-export table linking into the generated pages, link to `examples/`, a note that `context` is optional and that signatures omit type parameters |

- The five tutorial pages grow one example, the credit policy in
  `src/test/helpers/credit-policy.ts`. Each step starts from the previous step's code.
- Every claim is checked against the source or an existing test, not copied from the README alone.
- Diagrams are copied from `toMermaid` output.
- The overview page has no `sdk` frontmatter, which would
  [stop auto-population](https://www.mintlify.com/docs/api-playground/sdk-reference-setup).

### Stage 4: switch over

In this order:

1. The owner connects Mintlify to the repo, sets the site root to `docs-site` and the deploy
   branch to `main`.
2. The live site passes the success criteria below.
3. A pull request replaces the three README `TODO`s with the real URL, links `MIGRATING.md` from
   the site, and removes `docs.yml`, `generate-docs`, the HTML TypeDoc settings,
   `typedoc-github-theme`, `typedoc-plugin-mermaid` and the `genDocs` ignore entries.
4. The owner turns off GitHub Pages. Old links break, with no redirect.

## Testing Strategy

- **Existing suites stay green.** `test-dist/dts-snapshot.spec.ts` changes because of the new
  exports. Review that diff and confirm it only adds or documents declarations.
- **Decision examples are pinned.** `src/lib/decisions/jsdoc-examples.spec.ts` copies them
  verbatim. A changed `@example` updates that spec in the same commit.
- **Reference completeness and freshness** run in CI: `npm run docs:api:check` fails on a TypeDoc
  warning or a stale committed file.
- **Site checks are manual:** `mint validate`, `mint broken-links` and a page-by-page read.
- **Reader trials**, once, on the live site:
  - A newcomer (a person or a fresh agent) gets only the site URL and builds a decision.
  - A fresh agent gets only `llms.txt` and writes a policy with a flaky service.

## Boundaries

- **Always:** regenerate the JSON in the same commit as a source comment change; run the existing
  commands before each commit; check claims against source.
- **Ask first:** new dependencies; any runtime behavior change found necessary; pages or
  navigation groups beyond those listed; CI steps beyond the freshness check; merging the `feat`
  commit to `main`; removing the old site.
- **Never:** hand-edit the generated JSON; publish `docs/` content to the site; remove or weaken a
  test to get green; commit Mintlify tokens or other secrets.

## Success Criteria

1. `npm run docs:api` exits 0 with warnings treated as errors and `notDocumented` on.
2. CI fails when a source comment changes without regenerating the JSON.
3. The live reference lists every export of both entry points, and each option type shows its
   fields with descriptions.
4. Caveats and examples are visible on the reference pages.
5. All eight pages are live and cover the table above.
6. `mint validate` and `mint broken-links --check-anchors` pass.
7. The newcomer trial produces a working three-outcome decision in about 10 minutes.
8. The agent trial's policy type-checks and retries only outages (`retryOn: "thrown"`).
9. No README link points to `docs.example.com`, and the TypeDoc workflow is gone.
10. All existing commands pass.

## Not in scope

Hand-written symbol pages, a custom reference generator, snippet tests, marketing pages,
versioned docs, a recipes section.

## Resolved Questions (owner, 2026-11-29)

1. The source cleanup ships as a 2.1.0 release (assumption 4).
2. Old GitHub Pages links break. GitHub Pages is turned off with no redirect page.
3. The site uses a Mintlify subdomain, not a custom domain.

4. The subdomain is `ts-rules-composer.mintlify.site`. Availability is not checked. The owner
   confirms it when creating the site.

## Open Questions

None.
