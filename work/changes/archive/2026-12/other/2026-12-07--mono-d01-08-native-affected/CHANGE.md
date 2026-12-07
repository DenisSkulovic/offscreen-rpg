# MONO-D01-08 | Native Turbo affected selection replaces `affected-check`

**State: Done at source scope, 2026-12-07** (T01–T05 on `change/mono-d01-08-native-affected`; independent diff review DEFENDED WITH CONDITIONS, no Critical/High, conditions corrected). Native `turbo --affected` replaces `affected-check`; `globalDependencies` carries the oracle's global and unknown classes. Open owner decision before a main checkpoint: a non-ancestor base, `tools/verification` and unlisted new paths can select no tasks ([PROOF](PROOF.md#checkpoint-discriminators)). CI, pruned installs and image builds NOT RUN. [Group](../../../../open/monorepo-engineering/README.md) · [Tasks](TASKS.md) · [Source map](SOURCE-MAP.md) · [Proof](PROOF.md).

**Predecessors:** [MONO-D01-06](../2026-12-07--mono-d01-06-rule-enforcement/CHANGE.md) joined (hence D01-05). D01-04 and INFRA B1a/B1b are already on main. D01-08 and [D01-07](../../../../open/monorepo-engineering/mono-d01-07-module-graph-retirement/CHANGE.md) are independent of each other but share root files and join serially through the root custodian; the later refreshes on the landed tip. D01-04 has already removed `test:fast`; `turbo.json` `globalDependencies` is `[".node-version"]`. This Change deletes `affected-check`. Do not copy `turbo.json` from `implementation/wave-vi-first-playable` `b39e9b6fa`: that file has no `globalDependencies`. A silent empty selection still stops the Change. Accepting a narrower selection still needs a separate owner approval and is not granted by commissioning this packet.

## Authority

[Wave VII design](../../../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md) §6.1 (disposition `Replace`), §6.4 (affected-selection parity C05), §8 row D01-08, §9 S1 (raised, now within the ratified replacement). Owner-ratified 2026-12-06, including the native affected-selection cases. The ratified behavior to preserve is the engineering-tour rule: a missing, shallow or ambiguous Git state either errors or selects everything, never nothing.

## Outcome

1. Selection uses Turbo natively: `turbo run <tasks> --affected` with `TURBO_SCM_BASE`/`TURBO_SCM_HEAD`, `--dry=json` for plans and `turbo ls --affected` for package lists. No root alias and no wrapper script.
2. `turbo.json` `globalDependencies` carries the global inputs the retired tool treated as full-scope triggers ([SOURCE-MAP](SOURCE-MAP.md#oracle-the-retired-tools-global-and-fallback-behavior)); `.node-version` (added by D01-04) stays.
3. Every parity case of design §6.4 is observed, native against the retired tool's actual output, in disposable Git clones, with the result recorded per case. Native must equal or exceed the retired tool's selection. A case where native selects nothing for a path the retired tool treated as code (a silent empty selection) stops the Change.
4. `scripts/repo-tools/affected-check.mjs` and its test are deleted; root `repo:affected` is removed and forbidden in `root-command-surface.test.mjs`. `ci-change-scope.mjs` (CI lane selection) stays, and its `isDocsPath` export is no longer imported by a deleted caller.
5. Current instructions are rewritten in place: `ENGINEERING.md` L95–102, `docs/technical/platform/deployment-and-compatibility.md` L55, `scripts/repo-tools/README.md` L33 (the obsolete grouped-manifest receipt is deleted), and `architecture-boundaries.md` L111 only if it still names `affected-check.mjs` when this Change joins.

Narrowing is not adopted here. Where native selection is narrower than the retired tool for a non-documentation path (for example `infra/`, `content/`, `patches/`, `compose*.yaml`, `Tiltfile`), the default is to add that path class to `globalDependencies` (preserving full scope). Accepting the narrower selection is a changed guarantee that needs explicit owner approval (simplification authority) and is not made by this packet. CI keeps the full code lane (design §9 S4).

## Scope and exclusions

Only the paths in [TASKS](TASKS.md). Out of scope: adopting affected selection in CI, `ci-change-scope.mjs` semantics, `module-graph` (D01-07), dependency or lock edits, other repo-tools, caching policy of any task.

## Custody and dependencies

Root `package.json`, `turbo.json` and `root-command-surface.test.mjs` are held by this Change alone while it runs, serialized with D01-07 and INFRA. `globalDependencies` additions invalidate every task hash when any listed file changes; the cost is recorded, not hidden. `ENGINEERING.md` is shared with D01-07 on disjoint sentences.

## Execution

One coordinator, serial T01 → T05. Proposed branch `change/mono-d01-08-native-affected`, linked worktree, normal guard/join lock/archive/retirement. Experiments run only in disposable local clones: no network, installs, services or paid calls.

## Proof and closure

[PROOF](PROOF.md). CI, pruned installs and image builds are NOT RUN. After join the planner updates the group README row; if any case ended as an owner-approved narrowing, the decision is recorded in `ENGINEERING.md` in place.
