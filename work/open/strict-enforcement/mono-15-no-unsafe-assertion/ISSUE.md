# MONO-15 | An unsafe type assertion is a lint error

**Type:** Improvement (tooling; changes quality controls)
**State:** Done
**Standing:** owner acceptance pending.
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-18 (direct: forbid the dirty type casts)

## Outcome

`@typescript-eslint/no-unsafe-type-assertion` is an error for every TypeScript and TSX file. An assertion may widen, or follow a check TypeScript sees; it may not claim a narrower type than the value has. Every one of the 388 sites measured on 2026-12-18 is fixed at its cause, with no baseline and no `eslint-disable`.

## Requirements

- A value from outside the type system (JSON, a database row, a request, a third-party result) is validated with the package's schema or a real guard before it is used as a narrower type.
- A declaration that is too wide is narrowed at its source (for example Drizzle `text(column, { enum })`, a consumer-owned interface such as `TemporalClient`) instead of asserted at each use.
- Tests build typed values through real constructors and fixtures, or use a helper that states which contract an invalid input exercises.

## Scope

Rule in `eslint.config.mjs` (`files: TYPESCRIPT`); fixes in every workspace that had a site. `NO_DOUBLE_ASSERTION` stays: it still bans `as never`.

## Specification impact

None. No requirement statement changes. The best-effort story hint after an admission is one shared helper, `hintStoryChanged`, used by launch and by commands, and tested directly; that removed the last cast from the launch unit test without touching the finance seam.

## Verification record

See the commit that joins this issue. Eslint total errors per workspace, tsc per touched workspace and unit test counts are in the commit message. Integration, native, e2e and durable suites were NOT RUN; their edits are typechecked and read.

Behavior notes. A value that production cannot produce now throws a clear error or takes the safe branch instead of flowing on as the wrong type. Specific changes: a Redis rate-limit reply is validated; `request-outcome` throws `outcome_unknown` for a result that is neither admitted nor replayed; `temporal-payloads` drops a non-Error cause; authn and admin check the database with Drizzle `is()`. Drizzle `text(..., { enum })` columns in usage, stories and document-collections change only the TypeScript type: no DDL.
