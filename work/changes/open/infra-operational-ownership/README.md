# INFRA-D01 E2 A/B1 | Operational ownership construction group

**State: planned, not commissioned.** No Change is Ready, selected or dispatched; no source changed. Planning base `main` `3a23a33037b8d5906a6ca857305ff316bca10c31`. Authority: owner ratification of INFRA-D01 E2 A/B1 at `5c717fa722b0f1c2d85061176409fb16c293b104` (2026-12-06) and authorization of focused implementation-ready planning only. Ratification (D1) and the two independent reviews are recorded in [E2 §13](../../../designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md#13-decisions-review-record-and-next-gate); both review-1 High findings (H1 TTY dashboard, H2 partial-install helpers) are closed in design and carried as proofs in B1b T01 and B1a T01.

Design: [§4 anchors and caller closure](../../../designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md#4-selected-source-and-consumer-anchors), [§7 documentation findings](../../../designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md#7-priority-findings-and-documentation-reconciliation), [§9 A/B1 boundary](../../../designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md#ratified-ab1-scope-owner-d1-at-5c717fa72), [§13 counterpart conditions](../../../designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md#13-decisions-review-record-and-next-gate).

| Order | Change | Outcome | Predecessor / collision |
|---|---|---|---|
| 1 | [INFRA-E2-A](infra-e2-a-operational-docs/CHANGE.md) | Truthful operational entrance pages; documentation only | None. Collides with B1a/B1b on entrance pages |
| 2 | [INFRA-E2-B1a](infra-e2-b1a-generic-provisioning-retirement/CHANGE.md) | No generic `infra:up`/`infra:plan` or `offscreen cluster start`, `platform plan/up` activation; dependent proofs and selectors closed first | A joined (B1a edits the recovery bullets A writes). MONO serialization on root manifest and verification selectors |
| 3 | [INFRA-E2-B1b](infra-e2-b1b-stack-activation-retirement/CHANGE.md) | `stack up`/`reset` rejected before any effect; dashboard and dead activation code deleted | A joined. Ownership collision with B1a on `scripts/repo-tools/offscreen.mjs`, `offscreen.test.mjs` and the recovery bullets; serialize, either may join first |

**Why three Changes, not two or one.** A is documentation-only and independently useful. B1a's proof and selector closure must land in the same Change as alias removal; it is already six tasks. B1b shares only the `offscreen.mjs` router and two doc bullets with B1a. Those hunks are disjoint (`cluster`/`platform` cases vs `release` case), so the collision is serialized rather than folded into an eight-task Change.

**Why A precedes B1.** B1 must update every page that presents a removed command at the moment of removal. A gives the entrance pages one compact "exposed but not supported" bullet per page, so each B1 Change deletes its own commands from that bullet instead of rewriting entrance pages itself.

**Proposed target** `implementation/application-deployment`, branches `change/infra-e2-a-operational-docs`, `change/infra-e2-b1a-generic-provisioning-retirement`, `change/infra-e2-b1b-stack-activation-retirement`. Created only after independent readiness and explicit commission, from verified main. One coordinator per Change; no direct-main exception.

**Shared custody.** MONO custodies `package.json`, `scripts/repo-tools/root-command-surface.test.mjs`, `infra/verification/{verify.mjs,verify.test.mjs,CAPABILITIES.md}` (§13). [MONO-D01-04](../monorepo-engineering/mono-d01-04-tasks/CHANGE.md) (planned at the same base) also writes `package.json` and `root-command-surface.test.mjs`. Serialize the joins: whichever joins second refreshes those two files and keeps both deltas. DEV owns its host/Compose/launcher paragraphs and `tools/dev-environments`; OBS owns the observability proof decision recorded in §13.

**Out of scope for the whole group:** B2 component installers and live selectors, E resource custody and deletion, C DEV08 residual, D INFRA E1 native qualification, F telemetry, G Worker deployment. No live, cluster, Docker or provider operation. Native proof is NOT RUN and is not assigned here.
