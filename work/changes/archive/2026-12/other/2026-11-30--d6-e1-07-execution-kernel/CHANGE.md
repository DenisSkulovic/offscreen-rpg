# D6-E1-07 | Shared managed authority/locking and immutable execution initialization.

**Status:** READY (dependency-gated) per [independent pass 03](../../../../open/durable-story-execution/committee/readiness-03.md) at `410edccc8b91853f9cc0c6ca9bf1a350bc57abae` (earlier affirmative dispositions retained); not commissioned. **Planning source baseline:** `c8820f03cc2f787932faf0f8cec1ee6c07b41427` main; architecture [ratified](../../../../../designs/open/durable-story-execution/OWNER-ACCEPTANCE.md) at `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. **Target:** `implementation/durable-story-execution` only after explicit later commission; separate branch `change/d6-e1-07-execution-kernel` and linked worktree. [Group register](../../../../open/durable-story-execution/README.md).

**Outcome:** Shared managed authority/locking and immutable execution initialization.

**Predecessors:** D6-E1-01, D6-E1-02, D6-E1-03. Verify actual source postconditions and joined receipts before dispatch. **Shared ownership:** Private server core; no native transport. Parent serializes children and joins; no broad re-resolution or scope widening.

**Permitted lasting writes (only on later commission):**
- `packages/domain/story-execution/src/server/authority.ts`
- `packages/domain/story-execution/src/server/dispatch-types.ts`
- `packages/domain/story-execution/src/server/policy.ts`
- `packages/domain/story-execution/src/server/errors.ts`
- `packages/domain/story-execution/src/server/index.ts`
- `packages/domain/story-execution/src/server/lock.ts`
- `packages/domain/story-execution/src/server/initialize.ts`

No unrelated files, default profile/legacy cutover, live migration, native run, paid action, protected mutation or successor commission. [TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md). [CONTRACT](../../../../../../packages/domain/story-execution/CONTRACT.md) · [SCHEMA](../../../../../../packages/domain/story-execution/SCHEMA.md) · [RECOVERY](../../../../../../packages/domain/story-execution/RECOVERY.md) · [QUALIFICATION](../../../../../../packages/domain/story-execution/QUALIFICATION.md) · [CONSTRUCTION](../../../../open/durable-story-execution/CONSTRUCTION.md). Material contradiction or unsafe intermediate state returns to planner. Construction joins only to isolated Design branch; A1–A8 final qualification still binding.
