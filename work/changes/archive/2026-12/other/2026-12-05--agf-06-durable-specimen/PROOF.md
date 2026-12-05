# AGF-06 | Proof schedule

A6-G00 satisfied; A6-G01 native specimen PASS (receipt below); design acceptance and H02/C01 held.

| Gate | Indispensable before | Content |
| --- | --- | --- |
| A6-G00 | Readiness submission and execution commission | Refocus 01 DEFENDED WITH CONDITIONS; C1/C2 and N1–N3 recorded. Owner acceptance recorded. AGF-05 and AGF-05-R01 joined; AGF-01 `stepOperation` landed (met at `b90113c8a`). Verify the disposable environment before the first run: binary identity and digest, `unshare --net` with only `lo`, a loopback-only ephemeral server owned by the test parent, `timeout` bounds, and cleanup of every child, server process and temp directory on pass, fail or timeout. EG-2 holds (binary `sha256:960afddd…7c8a` recorded). EG-3 holds (`a9805fd50`). AGF-05 joined. |
| A6-G01 native specimen | Join | D1–D8 per TASKS. Temporal server only as the `existing-path` ephemeral loopback server inside the namespace. Running the server requires that native execution be authorized in the commission. |
| Design | E1-B acceptance | Owner acceptance of the joined receipt. Not evidence of the real USG executor fence (USG successor, C01/H02). |
| H02 / C01 | Any production durable workload | Held (`durable-agent-execution`) |

## Receipt A6-G01 (2026-12-05)

Native D1–D8 under `pnpm --filter @offscreen/models test:agent-durable` with the pinned Temporal CLI 1.10.1 (sha256 verified), in `unshare --user --map-root-user --net` with only `lo`, `env -i`, 300 s bound, a test-owned `existing-path` ephemeral server, a fixture model/usage server on loopback and a sentinel key: **29 tests, 29 pass, 0 fail, ~55 s**; `typecheck:agent-durable` clean; no `temporal` process and no scratch directory left. Other suites unchanged: agents 91, models 120. No shared Temporal, production Worker, provider, credential, funded operation or deployment. No dependency or lockfile change.
- **D1** bundle without plugin passes; a `node:fs` Workflow fails with `UnhandledSchemeError`. **D2** Workflow outcome and step messages deep-equal the in-process run; one POST per logical step; R01 marker byte-identical through Activity and history; nonempty reasoning detail refused with no tool effect. **D3** same-Run worker replacement (A drains, B continues) with one commit; identities partition A then B. **D4** D2/D3/D5 histories replay cleanly; `reordered.workflow.ts` fails replay with `[TMPRL1100] Nondeterminism error`. **D5** uncertain mutation after worker kill: heartbeat timeout, readback `applied`, one commit; indeterminate readback and a failing readback both end `unknown-effect` with no write retry and one close. **D6** cancellation during a held write: readback, one effect retained, closed once. **D7** exact-Run: same Workflow ID refused, foreign Workflow and replacement Run refused by the lane fence, Activity Info identity validation, planted identity refused on step and on tool. **D8** history census over decoded payloads (positive controls prove detection) and 170 KiB budget; `history-limit` refusal maps to the core's `context-limit` stop; no continue-as-new.
- Independent focused source review found one High (D8 census could not see byte payloads) and Mediums (tool-side planted executor, failing readback, doc drift); all fixed and re-run as above.
- **Recorded limits:** the tool Activity has no Usage-fence verify endpoint (tool fencing for a replacement Run is evidenced by the commit log); skill state is per process; the real USG executor fence, reasoning/streaming continuation, funded and real-provider paths remain held (H02/C01).

## Receipt (2026-12-05)

Archived on join; the native receipt A6-G01 above is the closing evidence (tested a8a523cfe).
