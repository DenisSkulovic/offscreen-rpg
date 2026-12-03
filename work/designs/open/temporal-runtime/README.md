# TMP-D01 | Temporal runtime renewal

**Standing:** revised native-first proposal, 2026-12-03, after the independent architecture committee and owner-selected simplification. Inspected published `main` at `3de72c87d5312699ae25bd9a6799cc6fd96bd8b0`. Not ratified, Ready or commissioned; no construction or live proof authorized. The owner supplied the requested local tracked-reference census; 66 matching lines across 23 paths, reconciled against published `main` `3e9bb91928da8633df10d7bcb7bee541f6e2eeef`. Local HEAD SHA was not printed in the transcript; local dirty state remains unobserved.

## Selected direction

Retain a small Node-only Temporal Client integration package. `apps/worker` composes the pinned native Worker SDK directly when a real compiled workload exists; qualification consumers use native APIs directly when retained. Retire the restartable host and withdraw the proposed replacement Worker wrapper, `/worker` entrypoint and additive Change. No parked deployment or production probe is required for retirement.

- [DESIGN](DESIGN.md): governing revised proposal, retained surface, exact known callers, proposed retirement dispositions and proof.
- [SDK-LIFECYCLE](SDK-LIFECYCLE.md): pinned native lifecycle evidence and the remaining startup limit.
- [Construction register](../../../changes/open/temporal-runtime/README.md): one coherent conditional retirement outcome, not a launch packet.
- [WRK-D01](../worker-pod/README.md), [AGT-D01](../agents/README.md), [OBS-D01](../observability/README.md): counterpart design owners. [OBS offer](FROM-OBS-D01-CHATGPT.md) remains evidence for metrics and trust, superseded on TMP Worker ownership.
- [GUIDANCE](GUIDANCE.md), [REFERENCES](REFERENCES.md), and the previous [specimen](specimens/worker.ts) are historical/advisory inputs. The 142-line wrapper specimen and its 17 mock-only experimental checks are not selected implementation or native evidence. Prior candidate recoverable at the inspected SHA above.

**Next gate:** owner/committee review of this revised boundary; settle owner dispositions of Agents, typed-inference and shared verification, reconcile WRK/OBS/INFRA/DEV, and then plan one atomic source-closure Change. The requested census is reviewed; exact revision-bound closure is rechecked before construction. See [DESIGN §3](DESIGN.md#3-exact-known-executable-caller-map-and-disposition). No new wrapper, no speculative plugin mechanism, and no silent loss of accounting, durable execution or namespace safeguards. Existing production source remains unchanged until separately commissioned. Subsequent `main` `1a1946d1e95e8988360d838bbfb55de005d8aeec` checked by compare: four documentation-only descendant commits, no TMP or caller source changes.
