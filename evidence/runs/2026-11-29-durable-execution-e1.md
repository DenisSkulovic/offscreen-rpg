# Durable Execution E1 joint qualification | 2026-11-29

**Disposition: PASS at the bounded E1 scope** (acceptance lead verdict; owner authorized final acceptance and integration on 2026-11-29, conditional on the custody and scrape checks recorded below, which passed). **Qualified candidate:** [`7da9ad3de205122207d997f3954433717cbd89d6`](https://github.com/DenisSkulovic/offscreen-rpg/commit/7da9ad3de205122207d997f3954433717cbd89d6) on `implementation/durable-execution`, clean checkout, accepted post-E2 main `b51125c0f08aa389920a37df7d5c0d257b586aee` synchronized (merge `3022a63d44c36e728a5313ed9694716066cdf206`). Authority: [DE-E1-03 PROOF](../../work/changes/archive/2026-11/durable-execution/2026-11-28--de-e1-03-joint-qualification/PROOF.md) and the [Design](../../work/designs/archive/durable-execution/README.md).

## Successful native qualification (acceptance run)

Owner-run `node infra/verification/smoke/temporal/qualify.mjs` through the PROOF.md invocation (`E1_QUALIFY=1`, `E1_TRACE=1`, `E1_SOURCE_SHA` = the candidate, private custody journal, 480 s timeout): **exit 0, 56 s**, finished 2026-11-29T00:32:29Z. Private evidence directory `iRIN5C`; no paid provider call.

| Item | Observation |
| --- | --- |
| Attempt / namespace | `c7860045d48f4d2ab3f536d8c0a584b3` / `offscreen-agent-poc-c7860045d48f4d2ab3f536d8c0a584b3`, namespace ID `32c0b2bd-bed5-4fa0-b0b5-1a4602c0474c`, strict create acknowledged, one-day (86400 s) history retention |
| Plain probe 5/5 | `normal`, `retry-once`, `duplicate-active`, `settled-restart`, `duplicate-closed`; queue `execution-probe-e1-9a8d1a34-4c93-4318-b404-dbb9c77bacfd`. Exact handles: normal `…-1` run `01a224b6-e8dc-7bca-9c46-5e5ade6204f5`; retry `…-2` run `01a224b6-e961-7698-8c01-b88dc67f4564`; duplicate/replacement `…-3` run `01a224b6-ed9a-7e37-9c07-3713bd3d4677` unchanged across active refusal, graceful Worker replacement and closed refusal (workflow ID prefix `execution-probe-e1-9c3332f7-7b3c-42ac-9cbf-b99462d70b9d`) |
| Agent Core 29/29 | Entire maintained `runScenarios` plus `runRecovery`; queue `agent-core-e1-f55a4343-d134-40d8-9c0d-85f830fdca9e`; 330 history events across cases. Replay: zero observations. Fresh-Worker recovery (`agent-core-e1-c5ffa602-e615-44ee-97d5-f74fce0ba1f8`, run `01a224b7-a6e4-730d-a11f-44b98369078e`): same run, two physical model starts, one completed tool, no second-generation tool (M01 satisfied) |
| Trace matrix | Five required positive cases finalized independently, 28 expected spans (plain normal 3, retry 4, replacement 8, researcher-tool 5, fresh-worker 8); exported 28/28, zero dropped, failed or incomplete, zero late-after-seal. Trace IDs: `bdb232660f0d3245d179ba363f920df2`, `2203dbaba1ef2a2f4047c235214c9613`, `e1c62259d64c04d6b758f7bf540c871f`, `bb2ecd1e6badc23f02579f4ad3e35f23`, `a2f0fbc1ae0954966df2f708e372ced6` |
| Tempo backend | Exact-ID GET verification, **28/28 spans verified, seven query calls** (1/1/1/2/2 per case); `backend.status verified`, `telemetryStatus backend-verified` |
| Exporter-negative | Separate case passed: native result completed, three local spans, failed submission, no backend query, excluded from positive counts |
| Final | `nativeStatus passed`, journal `complete`, no unresolved intent |

## Final evidence checks (read-only, 2026-11-29)

1. **Custody journal.** The maintained `inspectCustodyJournal` and `custodyVerdict` from `infra/verification/smoke/temporal/qualify.mjs` over the preserved `iRIN5C/custody.jsonl`: status `complete`, **147 records, zero unresolved, final record sequence 147** (`sourceSha` the candidate, `nativeStatus passed`, `telemetryStatus backend-verified`, `journalStatus complete`), **verdict PASS**.
2. **Prometheus scrape.** Existing forward `127.0.0.1:19090`, `up{job="temporal-server"} and (time() - timestamp(up{job="temporal-server"}) <= 90)`: four fresh series, all value 1, namespace `offscreen-dev-temporal`: roles `frontend`, `history`, `matching`, `worker`. This is the exact expression of accepted E2 dashboard panel `offscreen-temporal/501` and matches the E2 `temporal` workload selector and `temporal-server` job in `infra/platform/observability/coverage/native-services.json` (the same four components). Current scrape state only, not per-Workflow attribution.
3. **Owner-accepted substitution (explicit).** The owner accepted automated native history inspection (the runner's history predicates) and exact Tempo backend verification **in lieu of additional manual visual inspection**. No manual Temporal UI or Grafana Explore inspection was performed or is claimed.

## Evidence custody

All six private run directories were copied byte-identically (verified with `diff -r`) into the owner-only directory `~/offscreen-evidence/de-e1-03-2026-11-29` (mode 0700; SHA-256 manifest `~/offscreen-evidence/de-e1-03-2026-11-29.sha256`) before shutdown. Raw SDK logs and task tokens are **not committed**; this record carries only nonsecret identifiers.

| Directory | Candidate | Records | Outcome |
| --- | --- | --- | --- |
| `ZBmVcP` | `880e9086e08b60dacd286bb8da7d78fcf12c37d0` | 3 | Failed, `absence-ambiguous`; journal `namespace-refused`, no create issued, no namespace registered |
| `fT4y7z` | `3fd33aa9064ee253362de76f091fa6b9611e9653` | 9 | Failed at plain `normal`; corrected by `ab6424cc0` (native protobuf history event types) |
| `Sx5uUY` | `ab6424cc06709178b2e9ffdde7ec71f0b7415731` | 119 | Failed: probe passed; Agent Core `duplicate-active`; corrected by `9812ae862` (settle held workflow before duplicate proof) |
| `9tv2nT` | `9812ae862d31c85f7060721be5991b55fc97ad42` | 133 | Failed: probe passed; Agent Core `replay`; corrected by `7da9ad3de` (preserve original execution identity) |
| `uxsvEb` | `7da9ad3de205122207d997f3954433717cbd89d6` | 147 | Passed, complete, 0 unresolved (earlier same-candidate run at 00:28Z, namespace `offscreen-agent-poc-28c3ca69e45c4c03b31dcd57a383b61e`); **not** the designated acceptance run, preserved for completeness; not listed in the owner's five and recorded here as found |
| `iRIN5C` | `7da9ad3de205122207d997f3954433717cbd89d6` | 147 | **Passed; the acceptance run** |

All six journals finalize `complete` with zero unresolved. Every attempt that reached creation registered one namespace (all but `ZBmVcP`); **every created namespace stays registered**. One-day retention applies to Workflow history only and is not namespace expiry; no namespace or history was deleted and none is authorized (M04). The original T02 failures are retained history, not erased.

## The four native qualification corrections

Native proof exposed four defects fixed in source between the T01 receipt and the final candidate; each was found by a real native attempt, not by the offline suites.

| Commit | Correction |
| --- | --- |
| `3fd33aa9064ee253362de76f091fa6b9611e9653` | Recognize the exact native namespace-absence response in strict admission |
| `ab6424cc06709178b2e9ffdde7ec71f0b7415731` | Recognize native protobuf history event types in history inspection |
| `9812ae862d31c85f7060721be5991b55fc97ad42` | Agent Core suite settles the held workflow before the duplicate proof |
| `7da9ad3de205122207d997f3954433717cbd89d6` | Preserve original execution identity during replay |

## Offline gate and regression receipts (retained, not rerun at the final candidate)

The T01 offline joint receipt (all PASS: frozen install, runtime 45/45, Agent Core 33/33, `qualify` plus namespace tests 48/48, warm-path 10/10, module graph with identical 121 mismatches and identical four-app runtime and build closures, four-app `turbo` build 26/26 and typecheck 27/27, `git diff --check`) is retained as recorded at `68a043c0bc265e2823f8bff1e7bb25f25c751d88` in the [archived register](../../work/designs/archive/durable-execution/implementation-record/README.md#post-e2-synchronization-and-de-e1-03-t01-offline-receipt-2026-11-29). **T01 was not rerun at `7da9ad3d`.** The four corrections touched `infra/platform/temporal/namespaces.mjs` and the plain and Agent Core qualification test code, each with a focused regression test added in the same commit; the native run above is the proof at the final candidate. The later main synchronization changed none of the qualified paths (zero diff for `infra/verification/smoke/temporal`, `packages/platform/temporal-runtime`, `packages/ai/agent-core`, `infra/platform/{temporal,common,observability}`, the lockfile, root manifest and the module-graph tool) and was not itself natively qualified.

## Limitations (unchanged)

Graceful Worker replacement only. No hard-crash, server-failover, exactly-once external-effect, production, release-image or Docker closure claim. No new Agent Core security or license certification beyond the historical qualification gap. Unrelated merged main source (apps, database, wiki) was not natively qualified. Metric visibility is aggregate E2 service scrape state, not per-Workflow attribution. Exporter reliability beyond the bounded negative case is not claimed.
