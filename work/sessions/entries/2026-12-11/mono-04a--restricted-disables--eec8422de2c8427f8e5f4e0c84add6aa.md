# MONO-04A | outlaw correctness-boundary eslint-disable

**Date:** 2026-12-11
**Scope:** mono-04a
**Episode:** restricted-disables

## Owner input and rationale

After rejecting inline `eslint-disable` on experimental Node APIs and OTel deprecations, the owner asked whether certain disables can be outlawed because coding agents are tempted to silence errors. They accepted the recommendation to ban disabling correctness-boundary rules, keep described D-tier exceptions, and not set `noInlineConfig` on the main linter.

## Decision state

- **Agreed (owner):** disabling `@typescript-eslint/no-explicit-any`, `no-non-null-assertion`, `no-unsafe-*`, `ban-ts-comment`, `no-deprecated`, and `n/no-unsupported-features/*` is itself an error.
- **Agreed (owner):** described disables of project-default rules stay (control-character regex, query dependency arrays, accessibility exceptions).
- **Rejected:** silencing a design problem with an inline disable and a reason.

## Engineering substance

`@eslint-community/eslint-comments/no-restricted-disable` was already a dependency (MONO-04) and unused for this. The structure gate already uses `noInlineConfig` only for size/complexity. Specification sentences are in [No hidden debt](../../../../docs/system/engineering-environment.md#engineering-system) and [the compiler is a correctness boundary](../../../../.agents/rules/code-quality.md#typescript-conventions). Six existing `no-explicit-any` test disables become findings for MONO-FIX-INV.

Worktree: `/home/dskul/projects/offscreen-rpg-mono-04a-restricted-disables`, branch `change/MONO-04A-restricted-disables`, uncommitted.

## Next handoff

Independent review, then merge with `--allow-control-change` of the reviewed revision. Do not commit unless the owner asks. Do not take over `change/MONO-FIX-INV-careful`.
