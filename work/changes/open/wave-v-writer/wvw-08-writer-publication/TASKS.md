# WVW-08 | Tasks (PLANNED)

**Writes:** `packages/domain/story-play/{src/{writer,publication,drafts,at-hand,archive,db}/**,src/index.ts,test/**,README.md}`, plus `src/working/{filesystem,move}.ts` (published-passage protection only, in T03) and the migration stream in T06. `package.json` `exports` must not gain a publication path.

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
  - Compose as in CHANGE item 1. `/story` is over `working_set.base_edition`.
  - The per-invocation workspace binds `effectKey`, `intentSha256` and `observe` (WVW-05).
  - `WRITER_POLICY` (R1-11) is code-owned: steps, tool attempts, `submissionAttempts: 2`, output tokens, per-binding `maxInputBytes`/`maxOutputBytes`, and context caps lowered through `resolveCaps`.
- **Test:**
  - the scripted model drives one read and one edit through the real bindings against stubs;
  - **real-manifest admission:** every actual descriptor, with the maximum supported prompt (profile 8 KiB, maximum direction, 20 at-hand entries, skills catalog, workspace instructions), is admitted; one over-limit prompt is refused with its exact code.
- **Negative:** no `apply_patch`, `research` or group selection.
- **Stop:** the real manifest does not fit any `WRITER_POLICY` within the PD-4 ceilings. Report the measurements.

## T03 | Seal | PLANNER-READY

- **Requires:** T02 and WVW-06 joined (terminal tool kind; OD-3 approved).
- **May write:** `src/writer/{seal,submit-tool}.ts`, `src/drafts/capacity.ts`, `src/working/{filesystem,move}.ts` (the published-passage refusal only), `test/unit/**`.
- **Read:** group README OD-3, R1-1, R1-12; CAM E2 §2 terminal row; WVW-07 `captureSelected` and `resolveWorkingEffect`.
- **Algorithm:** as in CHANGE item 2, including the working-provider passage refusal.
- **Test:** unit validation: intentions 1–4; duplicate `document_id`; the passage file must be in the candidate area; a `{removed}` entry naming a document that is not removed.
- **Negative:**
  - a scratch path is refused as `recoverable` with `known-no-effect`;
  - an earlier passage is refused both at the provider and at seal.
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
  - As in CHANGE item 3, with the replay check before `commitManagedEdition`.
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
- **Algorithm:** CAM-Q5 cases, plus publication rollback: a failure at any step leaves no edition, publication, at-hand change or draft change. Also covered:
  - replay of a published attempt after a competing publication has moved the base: it returns the existing publication, not `stale-base`;
  - a stale base on a first publication: rolled back;
  - a concurrent second publication for the same admission;
  - a prepared result from another story;
  - a seal whose acknowledgement was lost, resolved after sealing;
  - an earlier passage edited, moved or deleted: refused;
  - at-hand conversion (R1-3);
  - archive and revocation serialization (R1-10);
  - writer admission at the maximum prompt (R1-11).
- **Also:** add `@offscreen/story-play` migration-stream entries per WVW-07 T06 (R1-13).
- **Stop.**
