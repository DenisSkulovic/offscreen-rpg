# LIB-E1-R06 | proof

Baseline `3e68bf05d`. Source SHA: parent of the archive commit on `change/lib-e1-r06-row-accounting`. Parked candidate `04f3075b6` resumed, not recreated.

| Check | Result |
| --- | --- |
| `pnpm --filter @offscreen/library run build:fixtures` | PASS |
| `pnpm --filter @offscreen/library test` | PASS 477/477 (368 at R05; 416/417 at parking) |
| `pnpm --filter @offscreen/library typecheck` | PASS |

Gate rerun by the coordinator on the final source (offline only). No SQL, cluster, storage, paid inference or production activation.

**Delivered**
- T01–T03 (accepted before parking): shared logical row codec and cap registry, mutation/seal/passage max-shape prechecks, opening/reference/budget capacity.
- T04: fixture accounting now validates exact canonical JSON text (parse, exact re-encode, physical cap checked first), measures the decoded logical value, counts duplicates independently, keeps opaque identity/digest text as text. Recording opening row supplies explicit nulls for `author_client_key`/`expected_predecessor_digest`; codec still refuses missing columns. Source-structure test covers every fixture INSERT and UPDATE and their ordering. Tests: exact logical bytes, round-trip refusal, NUL vs literal backslash-u, astral UTF-8, cap/cap+1, physical vs logical.
- Residual A: `verifyOpeningOperationCharge` validates every retained charge row and the singleton in full; `withdrawReleaseInPolicy` and `revokeAttachmentInCallerTx` validate the complete prospective release/grant row.
- Residual B: complete-row check before every opening (collection, root, slot, version, attachment set/attachment/grant) and reference (root, slot, version, release) admission insert; workbench `verifyOperationCharge` has the same retained-row validation. Charge/singleton inserts were already checked via `assertBudgetChargeRow`/`assertBudgetSingletonUpdate`.
- C1: three workbench sites no longer query the nonexistent `library_member_version.metadata`; typed select of title/role/authority/visibility/provenance, `parseMemberMetadata`, exact library/slot/version binding.
- C2: `precheckMutationReservation` calls the settlement algorithm `resolveArtifactVersionWrite`; fabricated title/path/role/base bindings removed; only revision/generation placeholders remain.
- C3: `maxEffectSlot` budgets 6 bytes per input byte for 128-byte executor and 64-byte outcome code, both attempts; one validator (rejects NUL/lone surrogates, no truncation) enforced in `issuePermit` and `markEffectReturned` (hence opening/reference/passage/recovery).
- C4: `CANONICAL_TEXT_CAPS` from `capacity.ts` (128 KiB mutation, 512 KiB passage, 1.5 MiB opening/reference, 3 KiB budget binding), tested independently of row caps.

**Behavioral coverage gaps (recorded, not claimed closed)**
- Over-cap refusal before the opening and reference ADMISSION inserts is not behaviorally tested (no practical stub through `lockAndRecheckPreparation`/`buildVerifiedCommitments`); typecheck plus the neighbouring wrapped-insert pattern only.
- Executor-escaping tests drive `library_mutation` and `library_preparation` shapes; opening/reference prechecks take no executor id (worst case budgeted; actual id enforced at `issuePermit`); passage precheck call site source-confirmed only.
- Escaped-key reorder cannot be detected by re-encode except for integer-like keys (same as production).
- Reference successor `memberCount` remains a MAX_INT placeholder (planner-owned, unchanged).
- Multi-column SQL CHECK sums in the fixtures are not mirrored as separate physical-sum checks.

**NOT RUN / native (LIB-A6/A7):** real SQL row readback, storage growth, quota races, real locks, reserved settlement with zero unallocated capacity, all SQL CHECKs.
