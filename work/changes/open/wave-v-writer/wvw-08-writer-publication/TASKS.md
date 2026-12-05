# WVW-08 | Tasks (PLANNED)

**Writes:** `packages/domain/story-play/{src/{writer,publication,drafts,at-hand,archive,db}/**,src/index.ts,test/**,README.md}`, plus the migration stream in T06. `package.json` `exports` must not gain a publication path.

## T01 | Tables | PLANNER-READY

- **Requires:** WVW-07 joined.
- **May write:** `src/db/tables.ts`.
- **Read:**
  - CAM E1 §6 (`story_publication` row);
  - CAM E2 §1b and CAM-E2-D5;
  - WSP-E2-D1 retained drafts.
- **Algorithm:**
  - `story_publication`: `UNIQUE(story_id, sequence)`, `UNIQUE(admission_id)`, `attempt_id`, `prior_publication_id`, `collection_edition`, the passage document and version, `offered_intentions jsonb`, created_at.
  - `story_publication_document`: PK `(publication_id, document_id)`, `version_id`, `role` (`passage` or `supporting`), `disclosure` CHECK.
  - `story_at_hand`: PK `(story_id, scope, document_id)`, `last_used_publication`.
  - `story_retained_draft` per WSP-E2-D1.
- **Test:** table list.
- **Stop.**

## T02 | Writer composition | PLANNER-READY

- **Requires:** T01, WVW-03.
- **May write:** `src/writer/**`, `src/drafts/provider.ts`, `test/unit/**`.
- **Read:**
  - CAM E2 §2 (composition table);
  - FND E2 §3;
  - `agents/src/composition/assemble.ts`;
  - `agents/test/fixtures/scripted-ports.mjs`.
- **Algorithm:**
  - Compose as in CHANGE item 1.
  - The per-invocation workspace binds `effectKey` (PD-8).
  - The manifest limits are a writer policy (for example 64 steps and 256 tool calls) and are code-owned.
- **Test:** the scripted model drives one read and one edit through the real bindings against stubs.
- **Negative:** no `apply_patch`, `research` or `discovery` group.
- **Stop:** assembly refuses the descriptor set (WVW-05 T04).

## T03 | Seal | PLANNER-READY

- **Requires:** T02 and WVW-06 joined (terminal tool kind; OD-3 approved).
- **May write:** `src/writer/seal.ts`, `src/drafts/capacity.ts`, `test/unit/**`.
- **Read:** CAM E2 §2 terminal row; WSP §4 `captureSelected`.
- **Algorithm:** as in CHANGE item 2.
- **Test:** unit validation (intentions 1–4, no duplicate paths, the passage file must be in the candidate area).
- **Negative:** a scratch path is refused as `recoverable`.
- **Stop.**

## T04 | Publication step | PLANNER-READY

- **DEPTH:** high: atomicity and lock order.
- **Requires:** T03.
- **May write:** `src/publication/{prepare,commit,disclosure}.ts`, `src/at-hand/**`, `src/drafts/settle.ts`, `test/unit/**`.
- **Read:**
  - CAM E1 §5;
  - CAM E2 §1b, CAM-E2-D5;
  - LIB E1 §5 (managed contract);
  - group README PD-2.
- **Algorithm:**
  - As in CHANGE item 3.
  - At-hand: convert per R1-3 (scratch dropped; candidate → `managed` only if in the new edition; adoption only if captured), then upsert with `last_used_publication = this`; delete rows of removed documents; then delete beyond 20, ordered by recency then `document_id`.
- **Test:** unit tests of disclosure inheritance and eviction order.
- **Negative:** no export path to `commitPublication`, and no flag parameter.
- **Stop:** publication needs a caller-controlled clearance input. That would be a PD-2 breach; record it and stop.

## T05 | Archive | PLANNER-READY

- **Requires:** T04.
- **May write:** `src/archive/**`, `src/index.ts`, `test/unit/**`.
- **Read:** CAM E2 §1b archive row; AUTHZ-Q3.
- **Algorithm:** as in CHANGE item 5.
- **Stop.**

## T06 | Migration and native suite | PLANNER-READY

- **Requires:** T01–T05, and a merge of the target head.
- **May write:** migration stream, `test/integration/**`.
- **Algorithm:** CAM-Q5 cases, plus publication rollback: a failure at any step leaves no edition, publication, at-hand change or draft change. Also covered: replay, a stale base, and a concurrent second publication for the same admission.
- **Stop.**
