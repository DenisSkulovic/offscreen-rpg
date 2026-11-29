# DER-E1-03 | inspected source

Baseline: `eb38918dbb42dca0033b8e2a09db34c83188fdcb`. Paths relative to repository root; `D/` = `tools/dev-environments/src/`, `DT/` = `tools/dev-environments/test/`, `AW/` = `apps/agent-worker/`, `IM/` = `infra/images/`.

| Source | Current defect / consumer |
| --- | --- |
| `AW/test/qualification-native.mjs` 375–444 | Session read error swallowed; only leaseAlive contributes to processesStopped. 01 shared read and actual park observations replace it. |
| `AW/test/qualification.mjs` 685–689, 1135, 1156 | Initial and park require explicit stopped and settled custody; keep strict, add current legacy zero/port evidence in native adapter without changing normal case list. |
| `AW/test/qualification-native.mjs` 250–275, 353–394, 490–641 | UID cache can map stale name; generation and logs read by name without bracket; cgroup read checks UID but not actual containerID/restart; shutdown mixes watch rows, CRI status lacks exact label check. |
| `AW/test/qualification-watch.mjs` `summarizePodEvent`, `runWatcher`/`follow` | Watcher retains UID/name/node/container/restart in rows, but follows once by UID and silently drops data beyond cap. Need explicit stream disposition; missing proof never pass. |
| `AW/test/qualification-native.test.mjs`, `AW/test/qualification.test.mjs` | Existing injected fixtures; add discriminator cases for each adapter boundary and retained streams. |

Historical acceptance source: archived WR-E1-06 `PROOF.md`; deferred TASK-WR-NATIVE. No normal client changes here, 01/02 own exec. No new workloads, no changes to app daemon/synthetic execution, no raw evidence committed.
