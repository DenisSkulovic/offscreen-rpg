# MONO-D01-08 | Native Turbo affected selection replaces `affected-check`

**State: Done at source scope, 2026-12-07** (T01–T05, then the owner-approved native-selection correction `642f38d0a`). Native `turbo --affected` replaces `affected-check` with its own Git semantics and six toolchain global inputs; incomplete or empty plans are accepted limits, never acceptance evidence. Independent review of the published correction: ACCEPT WITH MINOR CORRECTIONS ([PROOF](VERIFICATION.md#independent-review)). On main as a non-final source checkpoint (owner approval 2026-12-07); joint acceptance outstanding. CI, pruned installs and image builds NOT RUN. [Group](../2026-12-10--mono-d01-monorepo-engineering/implementation/EPIC.md) · [Tasks](SUBTASKS.md) · [Source map](SOURCE-MAP.md) · [Proof](VERIFICATION.md).

**Predecessors:** [MONO-D01-06](../2026-12-07--mono-d01-06-rule-enforcement/ISSUE.md) joined (hence D01-05). D01-04 and INFRA B1a/B1b are already on main. D01-08 and [D01-07](../2026-12-10--mono-d01-monorepo-engineering/implementation/mono-d01-07-module-graph-retirement/ISSUE.md) are independent of each other but share root files and join serially through the root custodian; the later refreshes on the landed tip. D01-04 has already removed `test:fast`; `turbo.json` `globalDependencies` was `[".node-version"]` at dispatch. This Change deletes `affected-check`. Do not copy `turbo.json` from `implementation/wave-vi-first-playable` `b39e9b6fa`: that file has no `globalDependencies`.

## Authority

[Wave VII design](../2026-12-10--mono-d01-monorepo-engineering/WAVE-VII-CANDIDATE.md) §6.1 (disposition `Replace`), §6.4 (affected selection, C05), §8 row D01-08, §9 S1 (raised, now within the ratified replacement). Owner-ratified 2026-12-06, including the native affected-selection cases. Owner decision 2026-12-07: accept native Turbo Git-selection semantics, retire the bespoke conservative fallback and use proportionate global task inputs. A missing or shallow base still selects everything.

## Outcome

1. Selection uses Turbo natively: `turbo run <tasks> --affected` with `TURBO_SCM_BASE`/`TURBO_SCM_HEAD`, `--dry=json` for plans and `turbo ls --affected` for package lists. No root alias and no wrapper script.
2. `turbo.json` `globalDependencies` is exactly `.node-version`, `.npmrc`, `pnpm-workspace.yaml`, `tsconfig*.json`, `packages/foundation/config/typescript/base.json` and `patches/**`.
3. Selection behavior is observed in disposable Git clones and recorded in [PROOF](VERIFICATION.md). Full commands and the applicable explicit checks are required whenever selection cannot establish sufficient scope.
4. `scripts/repo-tools/affected-check.mjs` and its test are deleted; root `repo:affected` is removed and forbidden in `root-command-surface.test.mjs`. `ci-change-scope.mjs` (CI lane selection) stays, and its `isDocsPath` export is no longer imported by a deleted caller.
5. Current instructions are rewritten in place: `ENGINEERING.md` L95–102, `docs/technical/platform/deployment-and-compatibility.md` L55, `scripts/repo-tools/README.md` L33 (the obsolete grouped-manifest receipt is deleted), and `architecture-boundaries.md` L111 only if it still names `affected-check.mjs` when this Change joins.

Divergent history, rewinds, paths no workspace or global input covers, taskless workspaces and deleted or renamed manifests can give incomplete or empty plans (owner-approved). CI keeps the full code lane (design §9 S4); CI lane selection and mandatory checks are unchanged.

## Scope and exclusions

Only the paths in [TASKS](SUBTASKS.md). Out of scope: adopting affected selection in CI, `ci-change-scope.mjs` semantics, `module-graph` (D01-07), dependency or lock edits, other repo-tools, caching policy of any task.

## Custody and dependencies

Root `package.json`, `turbo.json` and `root-command-surface.test.mjs` are held by this Change alone while it runs, serialized with D01-07 and INFRA. A change to a global input invalidates every task hash. `ENGINEERING.md` is shared with D01-07 on disjoint sentences.

## Execution

One coordinator, serial T01 → T05. Proposed branch `change/mono-d01-08-native-affected`, linked worktree, normal guard/join lock/archive/retirement. Experiments run only in disposable local clones: no network, installs, services or paid calls.

## Proof and closure

[PROOF](VERIFICATION.md). CI, pruned installs and image builds are NOT RUN. The owner-approved selection limits are recorded in `ENGINEERING.md`. Current-revision full verification is owed at [design §10](../2026-12-10--mono-d01-monorepo-engineering/WAVE-VII-CANDIDATE.md#10-qualification-still-outstanding-not-pass).
