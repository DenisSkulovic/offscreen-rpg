# WVW-08 | Proof

## Construction receipt (2026-12-06)

G01 passed on `change/wvw-08-writer-publication` before join. The native rows below are source-present and **NOT RUN**. They transfer to the WVW-09 qualification window and are not waived. No paid inference, production migration, deployment, or integration into main.

| Check | Result |
| --- | --- |
| Reference grep | `editionGrepMount` keeps repeatable read and drops only `accessMode: 'read only'`, so the read fence can take `FOR SHARE`. `seal.integration.js` 13/13 PASS on disposable PostgreSQL 18.7 (`wvw-08-native-pg`, loopback 55668), including the `/reference` edition mount and the seal refusals |
| `@offscreen/document-collections` | build, typecheck, unit 172/172 PASS |
| `@offscreen/story-play` | build, typecheck, unit 96/96 PASS. `exports` are `.` and `./db`. The built package root does not export `commitPublication`, `publishGenerated`, `publishPreparedOpening`, or `admitInTransaction` |
| Module graph | Same 2 pre-existing `forbidden-sql-free-closure` errors as `implementation/domain-wave-v` at `669e533a6`. No new violation |
| Independent confirmation | ACCEPT of T05a `3b20020cb`, T04 `3403de2e9`, T05 `043f3e4ab`, correction `256f068d3`, and the grep fix. No Critical or High finding. Medium: the sequence read is `readArchiveEntry`, not a `readPublication` alias; archive-vs-revocation racing is in the native file and NOT RUN |
| T06b publication integration | Source is in `test/integration/publication.integration.ts` and `test/fixtures/publish.ts`. NOT RUN |

## Planned gates

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test; module-graph shows no new violation; the `exports` resolution check shows `commitPublication`, `publishGenerated` and `publishPreparedOpening` unreachable |
| Relation integrity native | Group acceptance | A publication whose sequence ≠ `base_sequence + 1`, or whose admission belongs to another story, is refused by the composite FK. An opening admission over a `passage` base, or a continuation over a `foundation` base, is refused by the base FK. An attempt from another admission is refused. A foundation with an ordinal or intentions is refused. An authored publication with an attempt is refused. A `foundation` on an opening admission, a passage on an initialization admission, or a generated publication on a prepared-opening admission is refused by the composite FK. A duplicate `passage_ordinal` is refused. The generated columns are `STORED` |
| CAM-Q5 native | Same | Immutable at-hand rows per publication: only parent reads and accepted changes appear; a failed attempt writes none; the recency cap is 20; a rename follows the id; removed or inaccessible documents are omitted |
| Publication atomicity native | Same | Two connections: a decision admission racing a publication of its base either admits over the new head or is refused cleanly (no constraint error); opening-start under `continue` with no block is refused. A failure at any step leaves no edition, publication, at-hand or draft change. Replay is checked before stale base: after a competing publication, the replay returns the existing publication. A stale base on a first publication rolls back. Two concurrent publishers for one admission: the second waits at the story root and returns the existing publication (replay, not stale-base or not-sealed). Also covered: an erased sealed body refuses publication with nothing written; a prepared result from another story; seal recovery after sealing; the published-passage refusal; R1-3 conversion; R1-11 admission |
| Storage at publication native | Same | Published bodies land in `collection_content` as collection-scoped rows through the WVW-10 path, and the current projection serves them without decoding; retained drafts reference existing story digests and upgrade `optional` rows; a publication racing a story `eraseContent` of a draft or sealed body either commits first (erasure then tombstones the story copy) or waits for the erasure and refuses `content-erased` at step 1b, with nothing written to `collection_content` or anywhere else; an erasure committed between `prepareManagedEdition` and the transaction is refused the same way |
| Prepared opening native | Same | `publishPreparedOpening` publishes at sequence 1 (ordinal 1, authored, no attempt, no Usage row) with the release's 1–4 offered intentions stored in `offered_intentions`. It refuses an admission that has an attempt, and a release without intentions. A replay returns the same publication |
| Archive and drafts native | Same | Exact version and edition. History at or before the selected publication. The foundation is labelled. A released draft stays readable as history but leaves `/drafts`. Archive reads serialize with revocation (R1-10). `readDocumentAt` on a managed root returns the exact version at the edition, refuses a `versionId` not live there, returns not-available for an erased or corrupt body, and never falls back to latest; the ordinary pair still refuses managed roots |
| Joint | Group acceptance | WVW-09 |
