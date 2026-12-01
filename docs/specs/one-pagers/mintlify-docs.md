# Mintlify docs for ts-rules-composer

> Written before `SPEC-mintlify-docs.md`; historical.

Status: direction approved by the owner (2026-11-29). Not yet a spec.

## Problem Statement

How might we take a TypeScript developer, or their coding agent, from first look to correct
production use, without the docs drifting from the code?

## Readers and success

- Readers: an evaluator, a new adopter writing a first policy, and AI coding agents.
- Success: a first working decision fast, the traps used correctly, and a complete reference.
- Adoption is the README's job, not the docs site's.

## Recommended Direction

TSDoc is the single home for signatures, options and caveats, so IDE hover, the shipped `.d.ts`
files and the site all get the same text. Mintlify builds the reference from TypeDoc JSON through
its [`sdk` navigation property](https://www.mintlify.com/docs/api-playground/sdk-reference-setup).

One hand-written tutorial grows the credit policy (`src/test/helpers/credit-policy.ts`) from a
single rule to a production decision. It explains each trap where it appears and links to the
reference.

This replaces the 2026-11-28 note in `readme-v2-outline.md` (local note, not in the repo), "don't build on TypeDoc": TypeDoc is
accepted as the data source. Its HTML site is retired.

## What we measured (2026-11-29)

TypeDoc JSON export over `src/lib/index.ts` and `src/lib/mermaid/index.ts`:

- 0 errors. Both modules are present (50 and 2 exports).
- All 64 `@example` blocks and 38 `@caveats` tags are in the JSON.
- 29 warnings for `@param options.x` descriptions that TypeDoc ignores, so option docs are lost.
- 10 referenced types are not included, among them `WithRetryOptions` and `SafetyOptions`.
- `@caveats` and `@warn` are unknown block tags to TypeDoc.

Exports with no TSDoc summary: `RuleGraph`, `RetryOn`, `RetryStrategy`, `calculateDelay`,
`getNormalizedRule`, `getNormalizedRules`, `MermaidOptions`.

## Key Assumptions to Validate

- [ ] Mintlify renders `@caveats`. Test with a preview build. If it fails, move them to `@remarks`.
- [ ] Overloads such as `withRetry` and the `OutcomeToolkit` methods read well. Check in the same
  preview.
- [ ] The Mintlify plan includes `sdk` pages, and the site root can be a subfolder. Neither is
  verified.
- [ ] A newcomer gets a working decision in about 10 minutes. Have one person or a fresh agent try.
- [ ] The automatic `llms.txt` is enough for agents. Ask a fresh agent to write a policy from it.

## MVP Scope

In order:

1. **Preview spike:** `docs-site/` with the generated reference only. Settles the first three
   assumptions. Not `docs/`, which holds ADRs, specs and idea notes.
2. **Source cleanup:** export the option types and put field docs on them, document the 7 bare
   exports, name the two modules.
3. **Hand-written pages (about 8):**
   - introduction, with "when not to use it"
   - 10-minute quickstart
   - five tutorial steps: rules, decisions, outages, production wrappers, diagrams
   - "which tool do I reach for" overview, ahead of the generated reference
4. **Switch over:**
   - replace the three README `TODO`s with the real URL
   - link the 1.x migration guide (`MIGRATING.md`), which the TypeDoc site publishes today
   - retire the TypeDoc site: remove `.github/workflows/docs.yml`, the HTML-only TypeDoc settings
     and plugins, and turn off GitHub Pages. `typedoc` itself stays, for the JSON export.

**Delivery:** commit the TypeDoc JSON, with source links turned off to keep diffs small. CI fails
if the committed file is out of date.

## Not Doing (and Why)

- **Hand-written symbol pages or a custom generator:** more upkeep. Reconsider only if the preview
  fails.
- **Testing or type-checking snippets:** the owner chose review only. Accepted risk: readers and
  agents copy a wrong example. The CI freshness check covers the generated JSON, not snippets.
- **Marketing pages:** adoption is the README's job.
- **Versioned docs:** one version for now. `src/lib` is unchanged since `v2.0.0`.
- **A separate recipes section:** link to `examples/` instead.

## Open Questions

- Which URL or custom domain?
- Connecting the Mintlify account to the GitHub repo is the owner's step.
- After the switch, should old GitHub Pages links break, or redirect to the new site?
