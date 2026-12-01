# Specs

These specs explain why things were built the way they were. They are **not** the
source of truth: each one records what was intended on its date. For current
behavior, read the code, the tests and the README. Decisions that still bind are
in [`docs/adr/`](../adr/).

## Header

| Field | Meaning |
|---|---|
| `status` | `draft`, `approved` (not fully built), `implemented`, `superseded` (replaced as a whole) or `abandoned` |
| `date` | When the spec was approved. A comment says if the date was inferred |
| `superseded-by` | What has since replaced the spec, or parts of it |

The header is the current status. A `Status:` line in the body is the note made
at approval time.

## Changing specs

- Once a spec is implemented, don't rewrite its body. Update only its header.
- A change of direction gets a new spec, listed in the old one's
  `superseded-by`.

## One-pagers

[`one-pagers/`](one-pagers/) holds the notes that specs list as sources. They are
older than their specs and can be wrong or out of date.

Idea notes start in `docs/ideas/`, which is gitignored. When a spec lists one as
a source, move it to `one-pagers/` in the same commit as the spec. Some files
mention local notes, plans (`tasks/`) or review files that are not in the repo.
