# INFRA-E2-B1b | Close legacy stack activation at the CLI

**State: Done at source scope, 2026-12-07.** Commissioned in Claude Code and constructed in Cursor. Source `cb2c62450` on the B1a join `e20825c08`. Independent diff review PASS. Source tests: stack suite 50 pass and 2 baseline layout failures; router and acceptance 27/0/0. The TTY refusal ran. Native down, Kind and kubectl remain NOT RUN. Not final operational acceptance. Planning base `main` `3a23a33037b8d5906a6ca857305ff316bca10c31`. [Group](../2026-12-10--infra-d01-operational-ownership/implementation/EPIC.md) · [Tasks](SUBTASKS.md) · [Proof](VERIFICATION.md).

## Outcome

`stack.mjs up` and `stack.mjs reset` exit 2 before any of: dashboard selection, `collectProbes`, warm observation, `runTrackedEntrypoint`, the edge lock or a spawn. This holds whether the script runs directly on a TTY or not, through imported `runStackCliArgv`, and through the imported `buildStackPlan`. The following are deleted:

- the TTY dashboard, which spawned a child `stack.mjs up`;
- the activation-only planned runner;
- warm-up observation;
- the unreachable plan bodies for up/reset;
- four dead resource keys;
- the `offscreen release up` route;
- the retired `stack:up` acceptance suggestion.

`down`, `down-under-lock` (FD 9 verification), the exact 11-entry allowlist, `preserveNamespaces`, read-only status and the retained custody all stay unchanged.

## Authority

[E2 §9 stack row](../2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#ratified-ab1-scope-owner-d1-at-5c717fa72) (reviewer M2) and [§4 stack-lifecycle row](../2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#reverse-caller-evidence-and-exact-closure-scope). Owner ratification `5c717fa722b0f1c2d85061176409fb16c293b104`.

## Source map (verified at base)

| Anchor | Fact | Delta |
|---|---|---|
| `scripts/repo-tools/stack.mjs` L386–394 | `shouldUseStackDashboard(argv)` runs first and spawns `stack.mjs up` through `runStackDashboard` (`stack-dashboard.mjs` L17–20, L128) | script block calls `runStackCliArgv` only |
| `stack.mjs::runStackCliArgv` L304–385 | `down` re-exec under the lock at L308–316; `down-under-lock` FD 9 verify at L317–326; `up\|down\|reset` share L337: `collectProbes` L338, warm read L342, `runTrackedEntrypoint` L360 | reject `up`/`reset` as the first statement; the shared branch becomes `down` only, with probe→track order unchanged; usage `status\|down` |
| `stack.mjs` L11, L26, L105–149, L264–283 | dashboard import, `up` progress emit, `readWarmStackObservation` (used only by `up`), `defaultRunner` `planned` branch | delete. `runPlannedCommand` calls `runner(argv)` |
| `scripts/repo-tools/stack-lifecycle.mjs::buildStackPlan` L107–241 | up/reset already refused at L111–122, after which the up body L140–199 is unreachable (L193–196 read `clusterUp`, `releasePlatformEnsure`, `releaseInstall`) and reset body L216–233 (`clusterReset`) | positive admission of `down` only, before `loadOwnedResources` and preflight. Delete the up/reset bodies, `mismatchedImportRoots` and the unused imports. Drop the `requireHelm` argument |
| `infra/environments/release/owned-app-resources.json` L2–5 | `clusterUp`, `clusterReset`, `releasePlatformEnsure`, `releaseInstall`; the last two name files that no longer exist | delete the four keys. Consumer search: only `stack-lifecycle.mjs` L193–221 |
| `scripts/repo-tools/offscreen.mjs` L364–373, HELP.root L36, HELP.release L69–74 | `release up` delegates `stack.mjs up` | verbs `status\|down` only; `up` refused before `delegate` |
| `scripts/repo-tools/stack-acceptance.mjs` L137–138 | cold `--execute` suggestion `['pnpm','stack:up']`; the CLI forces `execute: false` (L297) | delete the cold branch (see decision) |

**Closure search** (run at base; repeat at executor base):

```bash
git grep -n "stack-dashboard\|shouldUseStackDashboard\|runStackDashboard\|emitStackProgress\|APP_PHASES\|readWarmStackObservation\|clusterUp\|clusterReset\|releasePlatformEnsure\|releaseInstall\|stack:up\|stack\.mjs.*up\|'release', 'up'" -- ':!work/**' ':!evidence/**'
```

The only code consumers are `stack.mjs`, `stack-dashboard{,.test}.mjs`, `stack-lifecycle.mjs`, `stack-run.test.mjs` L8–11 and L101, and `offscreen{,.test}.mjs` L93. `stack-lifecycle.mjs` is imported only by `stack.mjs` and tests. `infra/clusters/kind/manager/cli.mjs` imports `stack-preflight.mjs`, not the lifecycle module. CI and the root manifest have no `stack up` route; `stack:up` and `stack:reset` are already FORBIDDEN.

## Decisions

- **Down output.** Deleting the `planned` branch means down's `kubectl delete` output is captured, not streamed. stderr becomes the failure message. The exit mapping is unchanged (non-zero or null → failure, null → 1), and the deleted argv lines still print on success. No semantic change.
- **Acceptance pointer.** `commands` holds executable argv for printing. A runbook path is not argv, so the cold suggestion is removed, not replaced. The pointer to `docs/runbooks/deployment-testing.md` lives in the docs. Retiring the acceptance selector itself stays the §4 caller-review item.
- **`clusterReset`.** This key is not named in E2, but it is read only by the unreachable reset body, so it is removed with that body. `infra/clusters/kind/release/destroy.sh` stays (B2/E); its lock test at `stack-lifecycle.test.mjs` L257 is unchanged.
- **Left for B2/E.** `stack-preflight.mjs`'s `requireHelm` option stays. It becomes production-unused but is also used by `infra/clusters/kind/manager/cli.mjs` paths and its own test.

## Scope, custody, stop

Write only the paths in [TASKS](SUBTASKS.md). Predecessor: INFRA-E2-A joined. Ownership collisions:

- with B1a on `offscreen.mjs`, `offscreen.test.mjs` and the `infra/README.md` recovery bullets — serialize;
- with MONO on `infra/verification/CAPABILITIES.md` (REL-01 only).

Never run a real `down`: every down test uses injected `spawnSync` and runner.

Stop on a new consumer, an overlapping hunk change, or any test that needs a real tool or cluster. Out of scope: B2 installers, E custody, C, D, F, G.

## planned-impact.v1

| Plane | Disposition |
|---|---|
| Product | unchanged |
| Technical | changed: legacy stack command surface. Docs reconciled in T02 |
| Code | changed: paths in TASKS. Negatives in [PROOF](VERIFICATION.md) |
| Related | changed: `infra/README.md` Refused bullet, `infrastructure-operator-experience.md` L21, `local-developer-platform.md` L36, `local-development.md` L35 and "Local dependencies", `CAPABILITIES.md` L52 |

**Reconciliation ledger:** filled at closure.
