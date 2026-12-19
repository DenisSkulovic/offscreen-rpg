# Infrastructure operational follow-ons | deferred design proposal

**State:** deferred 2026-12-10, when the [INFRA-D01 operational ownership design](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/application-deployment/2026-12-10--infra-d01-operational-ownership/PROPOSAL.md) closed with A, B1a and B1b done at source scope. Not selected or commissioned.

**Reason for deferral.** The rows below were candidate outcomes in [E2 §9](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/application-deployment/2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#9-independent-evolutionary-work-proposals), each with bounded scope and stop conditions, not packets. None was selected.

| Follow-on | What it would do                                                                                                                                                       | Revisit when                                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| B2        | Disconnect the remaining normal installers and old live-qualification selectors ([infra README](../../../infra/README.md) still names them as exposed but unsupported) | The next infrastructure cleanup is selected                                          |
| C         | Finish the DEV-08 residual: the selected Redis stop exits 1; watcher and credential-rewrite proof; two-checkout isolation on Docker Desktop's opaque bind-mount paths  | A second checkout or developer needs isolated local services                         |
| D         | Qualify the accepted INFRA E1 deployment test on Kind (images, chart, CNPG grants, Gateway, N to N+1 upgrade)                                                          | Deployment testing is selected; needs its own authority                              |
| E         | Retire the obsolete estate after an exact caller and custody ledger                                                                                                    | With [platform-estate simplification](../platform-estate-simplification/PROPOSAL.md) |
| F         | Lean telemetry activation in a named test profile                                                                                                                      | With the [release environment](../release-environment/PROPOSAL.md)                   |
| G         | The first real Worker deployment                                                                                                                                       | A selected workload needs the Worker in a cluster                                    |

- Moving the remaining custom infrastructure commands onto one operator-experience standard, with per-command acceptance criteria: [migration map](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/infrastructure-operator-experience.md#migration-map-dated-status-and-remaining-proposals-not-implementation-commissions).

**Unverified at closure (2026-12-05).** Seven Redis advisories list no patched version and were not checked against the pinned 8.2.11. CVE-2026-89139 and CVE-2026-120091 for Temporal CLI 1.10.1 were not checked against NVD.
