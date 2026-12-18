# MONO-09 | A double assertion is a lint error

**Type:** Improvement (tooling; changes quality controls)
**State:** In progress
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-18 (direct: forbid the dirty type casts)

## Outcome

`x as unknown as T`, `as any as T`, `as never as T` and `x as never` fail lint everywhere TypeScript is linted. Every existing site is fixed with a real type, not moved or silenced: a narrow parameter type the code actually uses, a typed mock, a validated value, or a checked narrowing. No baseline, no allowance.

## Requirements

- **Kind of change:** maintenance against the baseline plus one enforcement sentence. [Code quality, the compiler is a correctness boundary](../../../../.agents/rules/code-quality.md#typescript-conventions) already forbids unchecked `as`; it now names the double assertion and says lint refuses it.
- **Requirements built to:** that bullet and [External values are `unknown` until validated](../../../../.agents/rules/code-quality.md#typescript-conventions). Component requirements and their specification tests are unchanged and are the judge of every production edit.
- **Open questions:** none.

## Scope

- **In scope:** the `no-restricted-syntax` selector `NO_DOUBLE_ASSERTION` in `eslint.config.mjs`; a witness (`scripts/repo-tools/double-assertion.test.mjs`); every existing double assertion in TypeScript, production and test.
- **Out of scope:** single `as T` assertions other than `as never` (reviewed separately), JSDoc casts in `.mjs`, `Reflect` and `Proxy` design in agents beyond what the types need.
- **Removed or replaced:** the one tolerated fixture cast (`as unknown as Tx`) from the lint rounds goes too; fakes satisfy a narrow structural type.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                         |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------ |
| Product       | unchanged   | No participant-facing behavior.                                                                              |
| System        | unchanged   | The engineering environment already says no hidden debt; the rule adds no allowance.                         |
| Component     | unchanged   | Production edits are behavior-neutral type changes; each package's tests judge them.                         |
| Related pages | changed     | [Code quality](../../../../.agents/rules/code-quality.md#typescript-conventions) names the double assertion. |

## Plan

1. Add the rule and the witness (done on the branch; the witness fails without the rule).
2. **Database fakes (63 sites, the root cause).** Drizzle's `Db` and `Tx` are nominal classes, so a structural fake can only exist as `{...} as unknown as Db`. [Test the real boundary](../../../../.agents/rules/code-quality.md#tests-barrels-and-productiontest-boundaries) already says SQL never runs against a mocked Drizzle client. The fix is a shared scripted node-postgres driver under a real `drizzle(...)` instance (`@offscreen/db/testing`): tests get a genuine `Db`, a genuine `Tx` through `db.transaction`, real generated SQL, and script rows or failures (lost COMMIT, lock timeout, connection loss) per statement. Migrate every `Db`/`Tx` fake onto it.
3. Other sites by kind: typed mocks, `JsonValue` built structurally or through a type guard, `Reflect.get` for proxies, narrow parameter types where a class is wider than the code needs (Mastra `Workspace`, `StoryPlayActivityDeps` fakes), validated values for deliberately invalid test input.
4. Fix package by package, one heavy job at a time; typecheck, lint, unit tests and the gate per package.
5. Join once, with `--allow-control-change` bound to the reviewed revision, when lint is clean everywhere.

## Verification record

Filled at closure.
