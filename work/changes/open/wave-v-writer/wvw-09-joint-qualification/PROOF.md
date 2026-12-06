# WVW-09 | Proof

**Qualification boundary (2026-12-06).** T01 source is aligned to the joined writer APIs (`preparePublication`, `submitProposalOperation`, `readArchiveEntry`) and `pnpm --filter @offscreen/story-play typecheck` PASS. The joint native suite, including the WVW-08 T06b publication integration, is NOT RUN. It is this Change's acceptance proof. No required case is waived and the suite is not passed.

The unexecuted command, on Node 24.19.0, serial, loopback disposable PostgreSQL only, no egress, with WVW-08 parent `56c5a11a4`:

```bash
pnpm --filter @offscreen/story-play build && DB_TEST_ADMIN_URL=<verified disposable superuser> pnpm --filter @offscreen/story-play test:integration
```

Owner: the acceptance lead. Expected result: the WVW-09 scenarios plus the WVW-08 native rows (relation integrity, CAM-Q5, publication atomicity including the decision race, both erasure cases and their race, storage, prepared opening, archive and drafts, revocation serialization). The seal regression already PASSed 13/13 on WVW-08; this command would run it again inside the integration glob.

| Gate | Before | Content |
| --- | --- | --- |
| Joint native | Group owner acceptance (provider-free boundary) | STOR-Q2 is proven in WVW-07 native and exercised end to end here. The CHANGE assertions (lifecycle, commands, CAM-Q1, CAM-Q4, CAM-Q5, AUTHZ-Q3, evidence and erasure, corpus, grep safety, export safety, termination) on one disposable cluster, on Node 24.19.0, with no egress |
| Independent source review | Group join to `main` | One focused review of the group diff and this evidence |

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
