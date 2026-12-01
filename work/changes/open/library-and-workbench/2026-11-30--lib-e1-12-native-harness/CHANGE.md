# LIB-E1-12 | Maintained isolated native component proof harness

**Status:** IMPLEMENTED — PARTIAL (2026-12-01, Claude Code; owner commissioned T01–T04 and expanded T01R). NOT archived, NOT joined: mandatory seams remain unimplemented (see [PARKED](PARKED.md)). Offline gate 662/662, build:fixtures and typecheck PASS at the branch HEAD; native A2–A8 NOT RUN. The earlier suspension (corrective predecessors R01–R06) is cleared: all joined at `5c2c0ec16`. **Baseline:** implementation `5c2c0ec161551d29fe3f1b8d258f11defe8c2fd4`. **Architecture:** [569841a32c7db72fb5f033e7d5916f56961b9d35](../../../../designs/open/library-and-workbench/OWNER-ACCEPTANCE.md). **Integration target:** `implementation/library-and-workbench` recorded; resume or create the existing authorized isolated `change/lib-e1-12-native-harness` worktree. [Group register](../README.md).

**Outcome:** Executable owned-target-only SQL/storage/restart and stress proof route for LIB-A2–A8; no live execution commission.

**Predecessors:** LIB-E1-10, LIB-E1-11 and corrective R01–R06 (including R02R/R03R/R04R). R06 archive `93b9001336b8d22ecb4f7c0e800245e359ed852e` is an ancestor with zero file differences to baseline; reported offline gate 477/477, build:fixtures and typecheck PASS. Native NOT RUN. Verify actual local target and postconditions; material drift returns to planner. **Shared ownership/collision:** None beyond serialized integration join.

**Permitted lasting source writes (source commission only):**

- `packages/domain/library/test/fixtures/fault-controller.ts`, `composition.ts`
- `packages/domain/library/test/joint-contract.test.mjs`, `native-barrier.test.mjs`
- `packages/domain/library/test/fixtures/native-target.ts`
- `packages/domain/library/test/native-runner.mjs`
- `packages/domain/library/test/native-target.test.mjs`
- `packages/domain/library/test/fixtures/native-history.ts`
- `packages/domain/library/test/fixtures/native-mutations.ts`
- `packages/domain/library/test/fixtures/native-adoption.ts`
- `packages/domain/library/test/fixtures/native-capacity.ts`
- `packages/domain/library/test/fixtures/native-plans.ts`
- `packages/domain/library/test/fixtures/native-journey.ts`
- `packages/domain/library/test/NATIVE.md`

On explicit expanded-scope commission only, T01R may also write `packages/domain/library/src/server/reference-releases.ts`, `packages/domain/library/src/server/publication.ts` (opening root byte guard only) and `packages/domain/library/test/reference-successor-replay.test.mjs` plus focused existing capacity tests named in T01R. No migration or external ABI change.

No production app wiring, legacy migration/cutover, provider credentials/calls, native operation, deployment, destructive cleanup, queue edit or successor commission. Use separate worktree and existing join lock. Do not infer independent readiness of the amended packet, implementation acceptance or native permission from this planner checkpoint. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). Parent selects exactly one eligible card; serialize cards in this Change. Assigned proof only; no broad suites by default.
