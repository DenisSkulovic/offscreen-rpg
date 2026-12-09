# MONO-CTL-01 | Quality-control protection

**Status:** Done at source scope (2026-12-09). ChatGPT REVISE of `8e3328e45`, then focused ACCEPT of `4755d62fe` ([review](REVIEW.md)). Squash-joined to `main` at `b403dcc87` with `--allow-control-change 4755d62fe`.

**Commission:** owner, 2026-12-09, bounded tooling Change that modifies protected controls. Baseline `c359f5b92`; the reviewed revision `4755d62fe` was refreshed onto `main` `dccd388a4`, and the closure onto `69e2bc0e2`, keeping main's suppression pruning and dependency changes. Neither refresh changed control content. The mechanism was selected by ChatGPT from the D1/D3 investigation. Requirement: [D3, mechanical control protection](../../../../../../docs/technical/platform/monorepo-engineering.md). The Knip inversion (D1) is excluded.

## What changed

Only `scripts/repo-tools/check-structure.mjs` changes behavior. No new gate, script or dependency (`typescript` and `yaml` are existing root dev dependencies).

- **T01 whole files.** `CONTROL_FILES` keeps its six entries and adds:
  - `eslint.config.mjs`, `.dependency-cruiser.cjs`, `.github/workflows/code.yml`;
  - `packages/foundation/config/typescript/` and `packages/foundation/config/package.json`;
  - `.prettierrc.json`, `.prettierignore`, `turbo.json`, `.node-version`, `.npmrc`.

  These use the existing comparison against the reviewed revision. None of their contents changed.

- **T02 fields.** `settings()` now returns named, parsed projections compared with sorted keys. The lockfile regex is replaced by the installed `yaml` parser. Projections:
  - the 11 root scripts CI and the gate run (the original four plus `lint:deps`, `format:check`, `typecheck`, `test`, `build`, `test:db`, `test:auth`);
  - root `packageManager` and `engines`;
  - the `packages` globs of `pnpm-workspace.yaml`, in declared order;
  - for 13 quality tools: their declarations (root dependency sections, `pnpm` overrides and patches, workspace catalog, named catalogs, overrides and patches) and their resolution (root importer, lockfile catalogs, overrides and patch hashes).

  A tool is matched in a pnpm selector (`eslint`, `eslint@>=10`, `a>eslint@<11`, `eslint>minimatch`, `@eslint/js@^9`) by a package-name boundary regular expression, not by splitting on `>`, because a range can contain `>`. A named catalog that pins no tool is left out. Refusals name the projection that changed. Unrelated dependency, catalog and manifest edits are not projected.

- **T03 strictness.** Every tracked or new `tsconfig*.json` is resolved by `ts.getParsedCommandLineOfConfigFile`. Every option TypeScript marks as a strict-family flag (`ts.optionDeclarations` with `strictFlag`) must be in effect by `ts.getStrictOptionValue`, so an individual `noImplicitAny: false` under `strict: true` is refused. `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` and `noImplicitOverride` must also be true.
  - A configuration that compiles nothing (a solution file with `files: []` and `references`, or a new package with no sources yet) must still resolve, but its flags are judged only once it has inputs. Only TS18003 (no inputs) is tolerated. Any other parse or `extends` failure is refused, naming the file.
  - The check is absolute: authorization does not admit a weaker configuration.
- **T04 suppressions.** Each file/rule count is capped at the target base count. With authorization it is also capped at the reviewed revision's count. A missing entry counts as zero, and there is no new-rule exception.
  - `eslint.code-suppressions.json` must stay empty, even with authorization.
  - Every refusal happens before `--prune` writes.
- **T06.** Edited in place:
  - [code quality](../../../../../../.agents/rules/code-quality.md#structure-gate): the control list, the monotonic allowance rule and the review-owned limits;
  - the [requirement set](../../../../../../docs/technical/platform/monorepo-engineering.md): D3 realization, the Structure row and gap 5.

## Evidence

| Check                                                                                                     | Result                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --test scripts/repo-tools/check-structure.test.mjs`                                                 | 9/9 PASS (6 existing tests, 3 added; existing tests extended)                                                                                                                |
| Same witness against main's gate                                                                          | 5 of 9 fail, so the witness tells the old gate from the new one                                                                                                              |
| Corrected witness against the first candidate `8e3328e45`                                                 | 4 of 9 fail: comparator selectors (H01), `noImplicitAny`/`strictNullChecks`/`useUnknownInCatchVariables` (H02), an unrelated named catalog (M01), reordered workspaces (L01) |
| Candidate gate on the candidate, `--allow-control-change <candidate>` (isolated proof, not authorization) | PASS against `c359f5b92`: structural lint and Knip pass, and the only authorized change is the gate itself; 6.4 s, about 700 MB (4.8 s before)                               |
| Main's gate on the candidate, unauthorized                                                                | refused: `check-structure.mjs` changed                                                                                                                                       |
| Candidate gate on `4755d62fe`, `--allow-control-change 4755d62fe` (before confirmation, isolated)         | PASS against `dccd388a4`; only the gate reported as authorized; 5.5 s, about 670 MB                                                                                          |
| Real-tree specimens (disposable worktree, candidate gate, removed)                                        | listed below                                                                                                                                                                 |
| Prettier and remark on changed files                                                                      | PASS                                                                                                                                                                         |

Real-tree specimens:

- **Refused:** an ESLint rule turned off; a dependency-cruiser rule moved to `warn`; the "Lint typed production" CI step removed; shared `strict: false`; Turbo `test.dependsOn` emptied; a local `noUncheckedIndexedAccess: false`; a local `extends` dropped; TypeScript and Turbo lockfile resolutions; the TypeScript catalog pin; the root `test` script set to `echo ok`; `engines`; the workspace globs; a post-review Turbo edit under authorization; authorized growth of an existing rule; an authorized new rule ID; an authorized non-empty ordinary suppression file.
- **Passed:** a new strict workspace; a new configuration with no inputs yet; an exact authorized ESLint change.
- **Passed the control check:** an unrelated dependency, catalog, lockfile and `exports` edit, and baseline shrinking. These were checked with a scratch controls-only copy of the gate that is not shipped. On the real tree the shrunk case then fails structural lint, correctly, because its violations still exist.

At the join, under the lock, on the reconciled tree: the target's gate with `--allow-control-change 4755d62fe` and the replacement gate both PASS against `69e2bc0e2`, with no control drift from `4755d62fe`, and the witness 9/9 PASS; the pre-push hook passed with the same authorization. Remote CI is NOT RUN.

## Limitations (review-owned)

- A package's own test and task scripts.
- Which files a compiler configuration includes.
- Package-level task overrides.
- The transitive dependency closure.

The gate keeps the tools from changing silently; it does not claim complete adversarial bypass prevention.

The gate's existing `pnpm exec` calls let pnpm verify and install dependencies when manifests changed without an install. This is pnpm behavior, already present, and unchanged here.

## Remaining

- D1: Knip enforcement is still the named `KNIP_ENFORCED` list.
- MONO joint qualification remains outstanding.
