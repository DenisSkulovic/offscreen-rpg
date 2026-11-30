# LIB-E1-R03 | proof

Baseline `ca5d29382`. Source SHA: parent of the archive commit on `change/lib-e1-r03-mutation-custody`.

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library test` | PASS 218/218 (197 at R02) |
| `pnpm --filter @offscreen/library typecheck` | PASS |

**Delivered**
- T01: public `mutate` dispatches only a `pending` reservation (previous `!('disposition' in reserved)` also dispatched applied/discarded/superseded receipts). Discard row stores the exact target as base, `reservedArtifactVersionId`/`reservedDocumentId` null (no collision with the partial unique index), deletes only the exact active pointer, advances the fence once.
- T02: `issuePermit` has explicit `ordinary`/`recovery` mode; ordinary refuses unless the slot has no attempts; `recoverIssuePermit` is the only attempt-two route; attempt ceiling no longer rejects a valid second-attempt settlement; settle/quarantine bound to current permit id and attempt number; D01 `busy` is a returned retryable attempt; namespace validated against trusted config before any permit (dispatch reordered); recovery revalidates original canonical request and digest, consultations and source bytes, invocation binding, fence, scope, grants, namespace and pending pointer before minting.
- T03: pure `src/internal/mutation-accounting.ts` — 32-receipt cap counting every retained status and kind incl. discard, exact replay free, cumulative 1 MiB body budget from persisted canonical requests with no refunds, pointer-plus-receipt custody check (quarantined receipt blocks another key); abandonment verifies custody scope/terminal phase, digest vs key and persisted bytes, pending pointer, clears only the matching pointer, keeps history; settle no longer throws after updating quarantine inside the same transaction.

**Negative (runtime, pure helpers/state machine):** ordinary duplicate while issued/after returned (`unavailable`, `busy`)/retired refuses; third attempt refuses; live-holder takeover refuses; stale permit/attempt cannot return/settle/quarantine; changed request digest refuses before any permit; 33rd key refuses for create and discard; quarantined row blocks different key.

**Recorded limitations (NOT claimed closed)**
- NOT RUN: runtime create → replay → discard → replay → superseded regression with no extra origin calls; lost-permit-ACK zero-origin; changed-request-before-origin; uniqueness enforcement; single fence advance; abandonment authority and rollback behavior. No fake executes the workbench Drizzle SQL; needs native PostgreSQL (LIB-E1-12) or an R05 fixture. Corresponding tests are source-structure only.
- Fresh snapshot disclosure on replayed receipts (CONTRACT §3/§5.1) was not re-verified beyond existing `projectMutationReceipt`/`discloseMutationReceipt`.
- Publication/reference-releases return and quarantine paths are not bound to exact permit/attempt (only the mutation path); the shared `quarantineEffectSlot(slot, expected?)` supports it.
- Recovery pre-read `loadPendingMutationContext` reads the stage by mission; stage change between reads is caught by in-transaction fence/pointer checks.
- Judgment for planner: "current terminal authority" for abandonment implemented as `custody.phase === 'terminated'` only.
- All-table logical-row accounting remains held R06; reference-shelf evidence R04; fixture authority R05.
- Superseded by audit H03/H04/H06/H08: replay, permit, retained-custody acceptance claims of LIB-E1-07..10; historical receipts unchanged.
