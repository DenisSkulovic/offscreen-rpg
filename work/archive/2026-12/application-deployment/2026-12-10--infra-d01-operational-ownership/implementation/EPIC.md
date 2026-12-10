# INFRA-D01 | E2 A/B1 operational ownership epic

**State: A, B1a and B1b are Done at source scope.** They are on main through the `implementation/application-deployment` merge `6a2e1b405`. B1a source is `fac3e31aa`; B1b source is `cb2c62450`. Native, cluster, Docker, Helm and live checks remain NOT RUN. Not final operational acceptance.

Commission history, not current standing: the owner commissioned the three Changes in Claude Code on 2026-12-06 against `0b05212e5`, in the order A → B1a → B1b. One independent readiness review at `e4d959c46` found A READY, B1a READY (gated on A and MONO serialization) and B1b READY (gated on A, serialized with B1a), with no Critical or High. Planning base was `main` `3a23a3303`. Authority remains the E2 ratification at `5c717fa72`, recorded in [E2 §13](../E2-OPERATIONAL-OWNERSHIP.md#13-decisions-review-record-and-next-gate). Review-1 findings H1 and H2 stayed closed in that design and in the B1 proofs. The archived packets keep their original receipts.

Design: [§4 anchors and caller closure](../E2-OPERATIONAL-OWNERSHIP.md#4-selected-source-and-consumer-anchors), [§7 documentation findings](../E2-OPERATIONAL-OWNERSHIP.md#7-priority-findings-and-documentation-reconciliation), [§9 A/B1 boundary](../E2-OPERATIONAL-OWNERSHIP.md#ratified-ab1-scope-owner-d1-at-5c717fa72), [§13 counterpart conditions](../E2-OPERATIONAL-OWNERSHIP.md#13-decisions-review-record-and-next-gate).

| Order | Change | Outcome | Predecessor / collision |
|---|---|---|---|
| 1 | [INFRA-E2-A](../../2026-12-06--infra-e2-a-operational-docs/ISSUE.md) | Truthful operational entrance pages; documentation only | **Done at source scope 2026-12-06**, archived; independent review corrected |
| 2 | [INFRA-E2-B1a](../../2026-12-07--infra-e2-b1a-generic-provisioning-retirement/ISSUE.md) | No generic `infra:up`/`infra:plan` or `offscreen cluster start`, `platform plan/up` activation; dependent proofs and selectors closed first | **Done at source scope 2026-12-07** (`fac3e31aa`). Independent diff review PASS. Native, cluster, Docker and Helm NOT RUN. Not final operational acceptance. |
| 3 | [INFRA-E2-B1b](../../2026-12-07--infra-e2-b1b-stack-activation-retirement/ISSUE.md) | `stack up`/`reset` rejected before any effect; dashboard and dead activation code deleted | **Done at source scope 2026-12-07** (`cb2c62450`). Independent diff review PASS. Native down, Kind and kubectl NOT RUN. Not final operational acceptance. |

**Why three Changes, not two or one.** A is documentation-only and independently useful. B1a's proof and selector closure must land in the same Change as alias removal; it is already six tasks. B1b shares only the `offscreen.mjs` router and two doc bullets with B1a. Those hunks are disjoint (`cluster`/`platform` cases vs `release` case), so the collision is serialized rather than folded into an eight-task Change.

**Why A precedes B1.** B1 must update every page that presents a removed command at the moment of removal. A gives the entrance pages one compact "exposed but not supported" bullet per page, so each B1 Change deletes its own commands from that bullet instead of rewriting entrance pages itself.

**Target** `implementation/application-deployment` (fast-forwarded from `2d11b4b01` to main `b00ebb9ed` at commission; no unique commits were lost), branches `change/infra-e2-a-operational-docs`, `change/infra-e2-b1a-generic-provisioning-retirement`, `change/infra-e2-b1b-stack-activation-retirement`. Created only after independent readiness and explicit commission, from verified main. One coordinator per Change; no direct-main exception.

**Shared custody.** MONO custodies `package.json`, `scripts/repo-tools/root-command-surface.test.mjs`, `infra/verification/{verify.mjs,verify.test.mjs,CAPABILITIES.md}` (§13). [MONO-D01-04](../../../other/2026-12-06--mono-d01-04-tasks/ISSUE.md) is joined on main `e7a94c9c5`. This target was refreshed from that checkpoint at `05d35ba74` before B1a, and B1a kept both deltas. DEV owns its host/Compose/launcher paragraphs and `tools/dev-environments`; OBS owns the observability proof decision recorded in §13.

**Out of scope for the whole group:** B2 component installers and live selectors, E resource custody and deletion, C DEV08 residual, D INFRA E1 native qualification, F telemetry, G Worker deployment. No live, cluster, Docker or provider operation. Native proof is NOT RUN and is not assigned here.

## Infrastructure review backlog

Unresolved findings from construction proof or inspection that are not commissioned repairs. Each row names evidence limits and a durable owner route; they are not waived operational guarantees.

| ID | Source | Finding | Evidence limits | Owner route |
| --- | --- | --- | --- | --- |
| INFRA-REV-01 | [DEV-07C-3](../../../other/2026-12-09--dev-07c-3-eslint-unused-imports/ISSUE.md) candidate proof (2026-12-09) | `infra/clusters/kind/manager/lifecycle.test.mjs` L106: `executeReleaseClusterCreate` returns `ok: true` when probes report `currentContext: 'minikube'`; test expects `ok: false` and a `foreign-context` refusal with no kind mutations. Failed assertion: `assert.equal(foreign.ok, false)` (**actual** `true`). | Reproduces on `main` `8eade340f` and on the accepted DEV-07C-3 candidate in isolated worktrees; not in the focused 116-test offline bundle; no attribution to DEV-07C-3 import edits. | INFRA clusters / application-deployment E2 recovery-hold source; fix when release cluster create refusal is commissioned. |
| INFRA-REV-02 | [GAME-OBS-08B](../../../other/2026-12-09--game-obs-08b-operation-spans/ISSUE.md) candidate checks (2026-12-09) | `infra/platform/observability/tests/readiness.test.mjs` failed intermittently in a full observability test run: 3 of 321 tests, among them `classifyInventory wrong pv claimRef uid refuses` (`helm render failed for obs-grafana`) and `classifyInventory stale deployment generation refuses` (`malformed values yaml`). | Seen in one run; the same tree passed 321/321 on later runs. Cause not investigated; the third failure was not captured. GAME-OBS-08B does not change the files these tests load. | INFRA observability artifact and readiness source (`infra/platform/observability`); fix when it recurs or that source is next commissioned. |
