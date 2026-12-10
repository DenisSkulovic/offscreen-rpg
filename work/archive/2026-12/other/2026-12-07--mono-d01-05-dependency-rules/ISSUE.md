# MONO-D01-05 | dependency-cruiser admission, rules at `warn`, fixtures and CI step

**State: Done at source scope, 2026-12-07** (T01–T08 on `change/mono-d01-05-dependency-rules`; independent diff review DEFENDED WITH CONDITIONS, no Critical/High, conditions corrected; join to `implementation/monorepo-engineering` follows). G-ISO = FAIL, so MONO-D01-07 takes Branch B, expanded by the owner dispositions in [PROOF §P5](VERIFICATION.md#p5--native-gap-discrimination-and-d01-07-parity-obligations-2026-12-07). CI, native qualification and the isolated single-violation case NOT RUN. Commissioned 2026-12-07. Independent readiness review 2026-12-07 against main `586d07efc8428a6e0b58a1b0799eb0fd2e11bc00`: no Critical or High. The owner commissioned this Change as the first of the remaining MONO batch and authorized exactly one registry resolution: the exact manifest pin `dependency-cruiser` `18.9.0` followed by `pnpm install --lockfile-only --ignore-scripts` (`pnpm add` re-resolves unrelated Better Auth/Zod peer contexts and is not used). One scoped lock exception is authorized, recorded under Lockfile below. No other dependency, script enabling, supply-chain relaxation or `allowBuilds` entry is authorized. Reviewed anchors stand after main `7126f40326eec0d7ad354b57db37a35027036b62` (Grafana documentation and session notes only). Construction target `implementation/monorepo-engineering`, refreshed from current main before dispatch. Not Done; no product source changed by this record. [Group](../2026-12-10--mono-d01-monorepo-engineering/implementation/EPIC.md) · [Tasks](SUBTASKS.md) · [Source map](SOURCE-MAP.md) · [Proof](VERIFICATION.md).

**Predecessors, joined on this main:** [MONO-D01-04](../2026-12-06--mono-d01-04-tasks/ISSUE.md) and INFRA-E2-B1a/B1b ([group](../../application-deployment/2026-12-10--infra-d01-operational-ownership/implementation/EPIC.md)). Root `infra:up` and `infra:plan` are already absent and forbidden. Rebase onto the dispatch tip of main; do not copy root manifests from `implementation/wave-vi-first-playable` `b39e9b6fa`, which is behind main and still contains those retired scripts.

## Authority

- Owner-ratified design: [Wave VII design](../2026-12-10--mono-d01-monorepo-engineering/WAVE-VII-CANDIDATE.md) §4 (rules, options, parity obligations, §4.3 conditional fallback), §4.6 (CI admission, nonzero refusal), §6.6 steps 1–3, §8 row D01-05. Ratification 2026-12-06 against `0b05212e5`. Nx is not reopened.
- Residual Lows from the design header are obligations of this packet: `sql-free` overlap with `schemas-pure`/`browser-no-server` (resolved as intentional, stated in the config, T04); tool-to-`db-migrations` edges unchecked as before (stated in the config, T04); Story Play `./schemas` dist-path fixture (proven now for both emitted shapes, file and directory, T06; the real package adds only its own case).

## Outcome

1. `dependency-cruiser@18.9.0` is an exact root devDependency. The lockfile delta is the tool and its closure (28 package records measured) plus exactly one authorized existing-resolution change: `@typescript-eslint/eslint-plugin@8.70.0` resolves `ignore@7.0.17` instead of `ignore@7.0.9`, and the then-unreferenced `ignore@7.0.9` record is removed. No other importer, package, snapshot or peer-context line changes (in particular Better Auth and Zod).
2. One root `.dependency-cruiser.cjs` carries every §4.3 rule, the §4.2 options and no wrapper, custom reporter or `--cache`. Every rule is severity `warn`. No rule is `error` in this Change.
3. Root `lint:deps` runs the ratified graph command (the source-tree list is corrected as in [SOURCE-MAP §Source trees](SOURCE-MAP.md#source-trees)); root `lint:deps:test` runs the fixture suite.
4. Fixtures run the unchanged production config against disposable real-pnpm-installed workspaces and assert rule name and resolved path: a positive and a negative per rule, the three browser-root shapes, the `@/` alias, `dist` source exclusion, `dist` edge resolution, the parse-failure case and the **undeclared workspace dependency precondition**.
5. Reporter refusal is proven at repository scale: nonzero for one violation, and for exactly 256 violations, in a disposable copy with `error` severity. If 256 exits 0, the CI step also gates on `jq -e '.summary.error == 0'` (two lines of workflow shell, no script).
6. `code.yml` job `code`: the `Build` step gets `id: build`; a `Dependency rules` step runs `pnpm lint:deps` and a `Dependency rule fixtures` step runs `pnpm lint:deps:test`, both after `Build` with `if: ${{ !cancelled() && steps.build.outcome == 'success' }}`. `ci_gate` already covers the job.
7. `root-command-surface.test.mjs` requires `lint:deps`.

## Conditional fallback (ratified, not claimed away)

dependency-cruiser alone is **not** claimed to detect every undeclared workspace dependency. T05 is a hard gate (G-ISO). The native pnpm-isolation mechanism must pass all of these on a real pnpm install:

- declared workspace import from production source resolves;
- undeclared workspace import from production source is refused;
- undeclared workspace import from a test file is refused;
- a workspace declared only in `devDependencies` (or `optionalDependencies`) imported from production source is refused, because `module-graph.mjs` `undeclared-production-import` accepts only `dependencies` and `peerDependencies` ([SOURCE-MAP §Parity gaps](SOURCE-MAP.md#parity-gaps-found-at-verification)).

If any negative resolves, G-ISO is FAIL: this Change records the outcome, keeps the unrelated rules and fixtures, and MONO-D01-07 retains the narrowly reduced manifest-versus-specifier check (its Branch B). Nothing in this Change deletes or weakens `module-graph`.

## Scope and exclusions

- In scope: the paths in [TASKS](SUBTASKS.md).
- Out of scope: any `error` severity, baseline resolution (D01-06), ESLint changes (D01-06), retiring `module-graph`/`host-domain-imports`/`affected-check` (D01-07/08), `allowBuilds`, any dependency other than `dependency-cruiser`, Docker/image files, Turbo config.
- No planted file in the real source tree. Fixtures run in OS temp directories.

## Custody and dependencies

- **One root custodian.** Root `package.json`, `pnpm-lock.yaml`, `.github/workflows/code.yml` and `scripts/repo-tools/root-command-surface.test.mjs` are held by this Change alone while it runs. `.dependency-cruiser.cjs` is created here and is MONO-owned thereafter ([design §4.1](../2026-12-10--mono-d01-monorepo-engineering/WAVE-VII-CANDIDATE.md#41-ownership-and-placement)).
- **Lockfile.** This Change is the only MONO writer of `pnpm-lock.yaml` for `dependency-cruiser`. Capability Changes keep their own manifest/lock custody; if any landed after the base, reconcile first and re-measure the delta. Never hand-edit the lock. The `ignore` exception is a one-time owner-authorized MONO-D01-05 exception (both versions were already in the base lock; the measured `pnpm add` route instead rewrote seven `@better-auth/*` snapshot Zod peer contexts `4.6.7`→`4.6.5` and was rejected); it does not relax lockfile custody or dependency admission for any other Change.
- **Install authorization.** T02 needs registry access (`pnpm install --lockfile-only` after the manifest pin). The commission must state it; without it the executor stops after T01. Scripts are not enabled and no `allowBuilds` entry may be added: a new build-script prompt stops the Change.
- **Incoming workspaces.** Rules classify by path convention; no package is pre-created. On this main, `@offscreen/stories` and `@offscreen/story-play` already match `packages/*/*/{src,test}`. `@offscreen/temporal-payloads` (`packages/foundation/temporal-payloads`, `src/` and `test/`) is on the Wave VI target and not on main; the same glob covers it if it joins first. `tools/storyteller-publish` (W6-02, `src/` and `test/`) is on `change/w6-02-storyteller-builtins` and not on main or the Wave VI target; if it has landed at dispatch, extend the command with `tools/storyteller-publish/{src,test}` and do not stop for that named tree. Any other uncovered workspace still stops T01. W6-04's `RESTRICTED_SUBPATH_IMPORTERS` entry is on `change/w6-04-usage-composition` `2c324854f` only; this Change keeps the commented section and does not edit `module-graph.mjs`.

## Execution

One coordinator, serial T01 → T08, no child swarm. Proposed target `implementation/monorepo-engineering`; branch `change/mono-d01-05-dependency-rules` in a linked worktree; existing branch guard, join lock, archive and retirement apply. No paid calls, services, destructive operations or unrelated edits.

## Proof and closure

[PROOF](VERIFICATION.md): offline source and fixture tests plus the single assigned registry install. Qualification outside this Change and NOT RUN: full CI on the changed workflow, frozen pruned release installs, image builds, DB integration, native browser closure, Workflow replay. After join the planner updates the group README and records G-ISO (PASS or the fallback branch) in D01-07's CHANGE.
