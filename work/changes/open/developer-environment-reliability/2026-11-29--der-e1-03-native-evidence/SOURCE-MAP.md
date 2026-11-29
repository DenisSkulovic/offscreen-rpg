# DER-E1-03 | inspected source

Baseline: `eb38918dbb42dca0033b8e2a09db34c83188fdcb`. Paths relative to repository root; `D/` = `tools/dev-environments/src/`, `DT/` = `tools/dev-environments/test/`, `AW/` = `apps/agent-worker/`, `IM/` = `infra/images/`.

| Source | Current defect / consumer |
| --- | --- |
| `AW/test/qualification-native.mjs` 375–444 | Session read error swallowed; only leaseAlive contributes to processesStopped. 01 shared read and actual park observations replace it. |
| `AW/test/qualification.mjs` 685–689, 1135, 1156 | Initial and park require explicit stopped and settled custody; keep strict, add current legacy zero/port evidence in native adapter without changing normal case list. |
| `AW/test/qualification-native.mjs` 250–275, 353–394, 490–641 | UID cache is per adapter/CLI invocation, can map stale name and rebind same UID after restart; generation and logs read by name without bracket or complete server output (`--limit-bytes`); cgroup read checks UID but not actual containerID/restart; shutdown mixes watch rows, CRI status lacks exact label check. |
| `AW/test/qualification-watch.mjs` `summarizePodEvent`, `runWatcher`/`follow` | Watcher retains UID/name/node/container/restart in rows, but follows once by UID and silently drops data beyond cap; watch parser skips malformed/overflow, second watcher can append same files. Exclusive claim, live continuity and explicit stream disposition required; hash alone not completeness. |
| `AW/test/qualification.mjs` `runStage` 632–769, `stageEvidence` 804–844, `CASES.privacy` 1117–1126 | Existing stage-begin/end fence append before cases/after observation, privacy currently trusts earlier scans only. Extend ready Pod rows with full incarnation and enforce same set across stage; final full retained stream canary scan and Activity identity conservation. `D/application/dev-agent-proof-session.mjs::readRunJournal` already strictly parses private journal; reuse, no new store. |
| `AW/test/qualification-native.test.mjs`, `AW/test/qualification.test.mjs` | Existing injected fixtures; add discriminator cases for each adapter boundary and retained streams. |

Historical acceptance source: archived WR-E1-06 `PROOF.md`; deferred TASK-WR-NATIVE. No normal client changes here, 01/02 own exec. No new workloads, no changes to app daemon/synthetic execution, no raw evidence committed.
