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

Joined to main as 43d6276a4 (squash of the branch commit). Lint rows for `as unknown as`, `as any as`, `as never as` and `as never`: 0 in every workspace. Witness `scripts/repo-tools/double-assertion.test.mjs`: 5 of 5 PASS. `pnpm check:structure --allow-control-change <rev>`: PASS. tsc PASS in every touched workspace.

| Suite                                                                        | Result                                                                                                                                            |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| story-play unit                                                              | 412 PASS                                                                                                                                          |
| document-collections unit                                                    | 193 PASS, 1 todo                                                                                                                                  |
| agents / models / db / cache / usage unit                                    | 99 / 143 / 34 / 23 / 7 PASS                                                                                                                       |
| stories / storyteller / admin / authn unit                                   | 42 / 34 / 34 / 11 PASS (authn 4 todo)                                                                                                             |
| apps/api                                                                     | 144 PASS (clean main 144)                                                                                                                         |
| tools/api-integration                                                        | 3 PASS, 1 FAIL, same failure as clean main                                                                                                        |
| tools/storyteller-publish                                                    | 8 PASS, 15 FAIL, same as before the change (digest mismatch from the earlier Prettier pass); the new database double is untested at runtime there |
| Integration, native, e2e, Playwright (apps/web host.spec) and durable suites | NOT RUN                                                                                                                                           |

Behavior notes. authn and admin now throw `TypeError` for a non-Drizzle database instead of casting; the three apps/api test files that passed `{}` were moved onto `scriptedDatabase`. The Redis rate-limit reply is validated and a malformed reply now throws into the existing local-counter fallback. A native tool-call input in `generate-step.ts` is parsed as JSON. The admission-time tool definition builds a lazy, never-connected Drizzle client instead of a Proxy. Test data changed: reads-publications limit parameter in where-params, reads-list LIMIT in values, admin `operations.test.ts` four-at-once stall moved from the AuthN query to `recheckSession` (its mid-flight `events` assertion now lists four authn then four audit entries). Open: let `ScriptedHandler` return a Promise and restore the original stall; the workarounds in the INVENTORY register.
