# INFRA-E2-B1a | Retire generic legacy provisioning

**State: Done at source scope, 2026-12-07.** Commissioned in Claude Code and constructed in Cursor. Source `fac3e31aa` on the refreshed target `05d35ba74`. Independent diff review PASS. Source tests: proof 95/0/0, diagnostic and adapter 18/0/0, infra CLI and presentation 104/0/0, planner and selectors 48 pass with the 3 baseline layout failures, surface and offscreen 10/0/0. Native, cluster, Docker and Helm checks remain NOT RUN. Not final operational acceptance. Planning base `main` `3a23a33037b8d5906a6ca857305ff316bca10c31`. [Group](../2026-12-10--infra-d01-operational-ownership/implementation/EPIC.md) · [Tasks](SUBTASKS.md) · [Source map](SOURCE-MAP.md) · [Proof](VERIFICATION.md).

## Outcome

No ordinary activation route goes through `infra:*` or `offscreen cluster|platform`. Concretely:

- The root `infra:up` and `infra:plan` are gone, and the root surface test forbids them.
- `infra-cli.mjs` is a status-only legacy recovery CLI. It positively admits `status`; `up`, `plan` and any unknown command exit 2. This holds for direct argv and for the imported `dispatchInfraCli`. None of them reaches the tracker, `kind`, `kubectl`, the runner, a report directory or the observation code.
- `offscreen` loses `cluster start` and `platform plan|up`, and rejects them before `observeAll` or `delegate`.
- The following are deleted: the generic mutating planner, `dev/platform.mjs`, `infra-progress.mjs`, `provisioning.mjs`, and the OBS `partial-install` gate with its implementation.
- Verification selectors and capability rows no longer claim coverage from the deleted planner.

This is closure of the generic route only. Direct `node infra/platform/*/install.mjs`, `offscreen postgres ensure` and the cluster-bootstrap adapters stay until B2. `offscreen dev …` belongs to DEV.

## Authority

- Design: [E2 §9 B1 table and "B1 outcome, bounded"](../2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#ratified-ab1-scope-owner-d1-at-5c717fa72), [§4 closure](../2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#reverse-caller-evidence-and-exact-closure-scope).
- Counterparts: [§13](../2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#13-decisions-review-record-and-next-gate). MONO accepted the root alias and selector edits. OBS accepted retirement of `partial-install`, the exact line list, and parser rejection before `createEvidenceDirectory`. DEV requires `dev-tilt.mjs` and `dev:legacy:*` to stay intact.
- Owner ratification: `5c717fa722b0f1c2d85061176409fb16c293b104`.

## Ordering inside the Change (binding)

Sequence: T01 (OBS proof) → T02 (provisioning) → T03 (`infra-cli` up/plan) → T04 (planner, selectors) → T05 (root aliases, `offscreen`) → T06/T07 (docs).

The two dependent proofs invoke `infra:up` or `infra-cli up` only after effects of their own: an evidence directory, an identity, a lock or a quota for `partial-install`; cluster observation and a report directory for `provisioning`. Both are therefore deleted before the CLI verb disappears. The root alias goes last. No intermediate commit leaves a selectable route that performs mutating or evidence effects and then calls a missing command. Between T03 and T05, `offscreen cluster start` and `platform up` still run read-only `observeAll` probes and then fail closed (exit 2) on the removed verb; that interim state is accepted inside this Change and closed by T05.

## Scope and exclusions

Write only the paths named in [TASKS](SUBTASKS.md). Not touched:

- `apps/`, `packages/`, database, Compose, images, native chart, CI or classifier, lockfile;
- `tools/dev-environments`, `dev:legacy:*`, `artifact-history.mjs` and the OBS install/upgrade/readiness code;
- `diagnostic-engine.mjs`;
- B2 installer modules and their read exports (`statusObjectStorage`, `observeGatewayStatus`, `loadVerifiedPins`).

No new runtime module, dependency, wrapper, alias or authorization env marker.

## Dependencies and custody

Predecessor: INFRA-E2-A joined. T07 edits the recovery bullet that A writes.

- MONO custodies `package.json`, `root-command-surface.test.mjs`, `verify.mjs`, `verify.test.mjs` and `CAPABILITIES.md`. Serialize with [MONO-D01-04](../../other/2026-12-06--mono-d01-04-tasks/ISSUE.md), which also writes `package.json` and the surface test. The second to join refreshes and keeps both deltas.
- Ownership collision with B1b on `scripts/repo-tools/offscreen.mjs` and `offscreen.test.mjs` (disjoint `cluster`/`platform` vs `release` hunks) and on the A recovery bullets. Serialize.
- B2 inherits these facts: the planner no longer imports `loadVerifiedPins`; `infra-cli.mjs` still imports the seaweedfs and gateway status exports.

## Stop conditions

- A closure search at the executor base finds a caller that is not in SOURCE-MAP.
- An edited file changed in an overlapping hunk since the base.
- A test would need Docker, Kind, Helm, a cluster or a network.
- An unrelated test changes its baseline result.
- OBS, MONO or DEV custody conflicts.

Stop only the affected task and return to the planner.

## planned-impact.v1

| Plane | Disposition |
|---|---|
| Product | unchanged; no player-facing behaviour |
| Technical | changed: operator command surface. Docs listed in T06/T07 are reconciled in place; `CAPABILITIES.md` rows CL-03, PL-01, PL-02, PL-05, PL-06, PL-08 and the intro |
| Code | changed: paths in TASKS. Negatives in [PROOF](VERIFICATION.md) |
| Related | changed: A recovery bullet in `infra/README.md`, component READMEs and runbooks in T06/T07; inbound links checked |

**Reconciliation ledger:** filled at closure, one row per changed document heading and per retired capability row.
