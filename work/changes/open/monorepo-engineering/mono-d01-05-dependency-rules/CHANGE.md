# MONO-D01-05 | dependency-cruiser admission, rules at `warn`, fixtures and CI step

**State: PLANNED, not commissioned.** Only MONO-D01-04 is commissioned. This packet is dispatchable only after an explicit owner commission that also authorizes the registry install in T02. Planning base `main` `5bf9111b79002357d1065300a83e5a0db499ac20`; design anchors verified against it. Not Done; no source changed. [Group](../README.md) · [Tasks](TASKS.md) · [Source map](SOURCE-MAP.md) · [Proof](PROOF.md).

**Predecessors (all must be joined on the target before T01):** [MONO-D01-04](../../../archive/2026-12/other/2026-12-06--mono-d01-04-tasks/CHANGE.md) (joins `turbo.json`, `package.json`, `code.yml` and `affected-check` edits, and removes `dist/test` writers that the dependency graph would otherwise traverse) and INFRA-E2-B1a/B1b ([group](../../infra-operational-ownership/README.md); removes root `infra:up`/`infra:plan`). D01-04 and B1 may join in either order; this Change rebases onto both and overwrites neither.

## Authority

- Owner-ratified design: [Wave VII design](../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md) §4 (rules, options, parity obligations, §4.3 conditional fallback), §4.6 (CI admission, nonzero refusal), §6.6 steps 1–3, §8 row D01-05. Ratification 2026-12-06 against `0b05212e5`. Nx is not reopened.
- Residual Lows from the design header are obligations of this packet: `sql-free` overlap with `schemas-pure`/`browser-no-server` (resolved as intentional, stated in the config, T04); tool-to-`db-migrations` edges unchecked as before (stated in the config, T04); Story Play `./schemas` dist-path fixture (proven now for both emitted shapes, file and directory, T06; the real package adds only its own case).

## Outcome

1. `dependency-cruiser@18.9.0` is an exact root devDependency. The lockfile delta is the tool and its closure only (about +27 package records, re-measured), with no existing importer or package resolution changed.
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

- In scope: the paths in [TASKS](TASKS.md).
- Out of scope: any `error` severity, baseline resolution (D01-06), ESLint changes (D01-06), retiring `module-graph`/`host-domain-imports`/`affected-check` (D01-07/08), `allowBuilds`, any dependency other than `dependency-cruiser`, Docker/image files, Turbo config.
- No planted file in the real source tree. Fixtures run in OS temp directories.

## Custody and dependencies

- **One root custodian.** Root `package.json`, `pnpm-lock.yaml`, `.github/workflows/code.yml` and `scripts/repo-tools/root-command-surface.test.mjs` are held by this Change alone while it runs. `.dependency-cruiser.cjs` is created here and is MONO-owned thereafter ([design §4.1](../../../designs/open/monorepo-engineering/WAVE-VII-CANDIDATE.md#41-ownership-and-placement)).
- **Lockfile.** This Change is the only MONO writer of `pnpm-lock.yaml` for `dependency-cruiser`. Capability Changes keep their own manifest/lock custody; if any landed after the base, reconcile first and re-measure the delta. Never hand-edit the lock.
- **Install authorization.** T02 needs registry access (`pnpm add`). The commission must state it; without it the executor stops after T01. Scripts are not enabled and no `allowBuilds` entry may be added: a new build-script prompt stops the Change.
- **Incoming workspaces.** Rules classify by path convention; no package is pre-created. If Wave V/VI packages (`stories`, `temporal-payloads`, `story-play`, `web/*`) have landed, T01 re-censuses and the fixtures need no edit.

## Execution

One coordinator, serial T01 → T08, no child swarm. Proposed target `implementation/monorepo-engineering`; branch `change/mono-d01-05-dependency-rules` in a linked worktree; existing branch guard, join lock, archive and retirement apply. No paid calls, services, destructive operations or unrelated edits.

## Proof and closure

[PROOF](PROOF.md): offline source and fixture tests plus the single assigned registry install. Qualification outside this Change and NOT RUN: full CI on the changed workflow, frozen pruned release installs, image builds, DB integration, native browser closure, Workflow replay. After join the planner updates the group README and records G-ISO (PASS or the fallback branch) in D01-07's CHANGE.
