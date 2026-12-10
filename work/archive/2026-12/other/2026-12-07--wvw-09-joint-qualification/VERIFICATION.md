# WVW-09 | Proof

**Current standing: PASSED (2026-12-07), candidate `d26ae73e8`, parent `361c95bb7`.** Independent source review of the correction scope: ACCEPT, no Critical or High findings (production changes: `working/filesystem.ts`, `working/grep.ts`, `tools/workspace-tools.ts`, `writer/compose.ts`; `publication/prepare.ts` is byte-identical to the joined WVW-08). Node 24.19.0, serial, disposable PostgreSQL 18.7 (`postgres:18.7-bookworm`, `127.0.0.1:55690`): `pnpm --filter @offscreen/story-play test:integration` exit 0, 147 tests, 147 pass, 0 fail, 0 skipped. Joint file passes in full. Corrections since the run above: the bound-tool boundary admits only the three `MoveRefusal` codes as recoverable; the injected concurrent write in continuation 1 is refused as `read-required` before `writeFile` (provider CAS stays in the native working tests); `/drafts` is addressed by the retained path (`/drafts/scratch/idea.md`), normalized without its leading slash; publication fixtures prepare once and reuse the result; temporary diagnostics removed from `prepare.ts`. `@offscreen/agents` unit 125/125, story-play unit 96/96. Lint: two errors remain in files this change does not touch. WVW-10 G03/STOR-Q1 and G04/STOR-Q4 remain NOT RUN (acceptance lead).

```bash
pnpm --filter @offscreen/story-play build && DB_TEST_ADMIN_URL=<verified disposable superuser> pnpm --filter @offscreen/story-play test:integration
```

| Gate | Before | Content |
| --- | --- | --- |
| Joint native | Group owner acceptance (provider-free boundary) | STOR-Q2 is proven in WVW-07 native and exercised end to end here. The CHANGE assertions (lifecycle, commands, CAM-Q1, CAM-Q4, CAM-Q5, AUTHZ-Q3, evidence and erasure, corpus, grep safety, export safety, termination) on one disposable cluster, on Node 24.19.0, with no egress |
| Independent source review | Group join to `main` | DONE: ACCEPT at `d26ae73e8`, no Critical or High findings (2026-12-07) |

**Downstream owners (held):**

- **Step 5:**
  - Usage, quote and finance steps around admission;
  - DUR clearance before `publishGenerated`;
  - `story_play_step` generation evidence;
  - Temporal;
  - CAM-Q6, FND native, DEL-Q1;
  - the cross-worker part of FND-Q5;
  - tool-level replay (C6).
- **Step 6:** CAM-Q3.
- **Activation:** routes and exported operations (FSX/PLIB/DWB/LWP construction); the invoking authority for `eraseContent`.

## Historical runs (superseded; kept as evidence)

**Qualification (2026-12-06).** Parent `56c5a11a493253d9ca7e032528f8783afa67d10c`. First native run of `5516cdda017a119273a91fe7703f851b40e4a64b` on Node 24.19.0, serial, disposable PostgreSQL 18.7 at `127.0.0.1:55668`: exit 1, 145 tests, 128 pass, 17 fail, 0 skipped. Log `/tmp/wvw-09-t02-5516cdda0.log`.

Fixture corrections then ran `admission.integration.js`, `publication.integration.js`, and `writer-joint.integration.js` together: exit 1, 46 tests, 36 pass, 10 fail, 0 skipped. Admission and publication, including the three CHECK negatives, replay, stale-base baseline, foreign-collection, foreign-admission, storage join, and one revocation race, passed. Log `/tmp/wvw-09-affected-fixtures.log`.

The two localized failures are corrected on this branch and are not final acceptance. `write_file` of a missing scratch file and a nested story file now returns ok with `known-applied`. The cause was `stat`: story-play's CommonJS `FileNotFoundError` is not the ESM class Mastra's read-before-write check swallows, so `writeFile` never ran. Missing-file `stat` now throws the ESM class. Direct creates, stale CAS, and the attempt fence still pass.

The multi-page base edition is head edition 3, 520 visible documents, not eager, and indexed because it is the head. Direct `grepEdition` under repeatable read returns all 520. Before any concurrent mutation, `overlayGrep` dropped them when the slow working body exhausted the deadline after the base scan and before those hits were copied. Base identities are now resolved before that scan. The concurrency fixture then passed: 521 snapshot paths, no duplicates, `incomplete: deadline`.

The joint file is still not passed. Scenario A initialization and opening-start pass. Continuation 1 stops at step 2 with `unknown-effect` and unresolved effect `e1` (the first `edit_file` after the injected concurrent write); the turn is quarantined. Continuations 2 and 3, CAM-Q4, and the evidence receipt check then fail because that publication was not created. Grep safety and export safety in the same file pass. The complete integration glob was not re-run. WVW-10 G03/STOR-Q1 and G04/STOR-Q4 remain NOT RUN. Nothing is activated.
