# WVW-R01 | Tasks (PLANNED)

**Writes:**
- `packages/platform/document-collections/{src/editions/read.ts,src/adapters/mastra-filesystem/edition-filesystem.ts,test/**}`
- `packages/domain/storyteller/{src/profiles/{reads,operations,results}.ts,test/**}`

- `packages/ai/agents/{src/tools/workspace-tools.ts,test/**}` (T04 only)

No schema, migration or dependency edit.

## T01 | Collections read transactions (F01–F03) | PLANNER-READY

- **Algorithm:** CHANGE items 1–3 for Collections. `authorizeRead(tx, …)` locks the grant row `.for('share')` after reading the root.
- **Native tests:**
  - a locking `authorize` inside the provider;
  - revoke blocking and revoke-first refusal;
  - a future edition is `NOT_AVAILABLE`;
  - a race in which an edit commits after the revoke is never visible.
- **Stop:** a read needs a lock on the collection root to be correct.

## T02 | Storyteller read transactions and skill-name ambiguity (F03–F04) | PLANNER-READY

- **Algorithm:** CHANGE items 3–4 for Storyteller. `ambiguous-skill` joins the result union.
- **Tests:**
  - a unit test for the duplicate-name refusal;
  - a native test showing no revision row is written;
  - a native test where unshare or revoke racing a read serializes.
- **Stop:** a read path that cannot take the root lock without changing the mutation lock order.

## T04 | WVW-05 hardening (M1–M3, L4–L5) | PLANNER-READY

- **Algorithm:** CHANGE item 5.
- **Proof:** agents build, typecheck and test; models `test:agent-turn`.
- **Stop:** Mastra requires a resolver-only filesystem for a supported writer path.

## T03 | Native rerun and closure | PLANNER-READY

- Run N01 and STO in full on one disposable PostgreSQL 18, created and removed by the run.
- Archive the packet, integrate, and retire the worktree.
