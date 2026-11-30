# DV-E1-04 | assigned proof

**Standing:** NOT RUN. Source/fixture only; no commission. Record exact command/exit/test counts and positive/negative evidence; no fabricated result or live action.

## 1. Long history and resources (NOT RUN)

Run pinned Node at package cwd `pnpm run build && node --test test/history.test.mjs`. Fixture generator from reviewed lab, deterministic seed 123456789, five histories in exact order (small 10,000; append 300; scattered 300; JSON 300; rewrite 100). Only generator copied, not prototype codec. Use distinct fixed UUID per history if necessary; verify exact canonical content, parent/generation and expected logical hash independently from generated expected data; observe actual persisted object sizes from fake store, independent level6 deflate over exact expected logical bytes plus 13 snapshot header, sum actual physical bytes. Incremental small and append totals <=65% of compressed snapshot total individually; rewrite may snapshot. Count actual tags/anchors; cold sample every 100th + genesis, 31/32 boundary and final exact read each history using new instance, <=2 origin GETs; no growing chain. Measure pinned process CPU (process.cpuUsage), RSS (process.resourceUsage().maxRSS), elapsed, per-stage counts and sizes, report no hard latency SLA. Max valid record (1MiB, Markdown/JSON cap fixtures from 01), concurrent four maximum admitted operations, fifth refusal, yield sentinel and release after errors. Bound fixture memory and use owned temp only if needed; no production corpus or real provider. Inject lost/corrupt anchor in separate fixture and verify independent snapshot. Full rewrite, scattered, insert/delete and JSON shape changes remain exact. Fail gate if size ratio, integrity, request cap or bounded resource policy fails; return evidence rather than tuning design silently.

## 2. DV-A5 portability and isolation (NOT RUN)

At package cwd `pnpm run build && node --test test/portability.test.mjs test/isolation.test.mjs`. New LocalObjectStorage per owned mkdtemp path; copy only known physical keys from instrumented fixture incl genesis/required anchor; actual fresh child process imports built class and LocalObjectStorage, verifies exact hash/record from copied root, no secrets; use spawnSync with 10s timeout and 64 KiB maxBuffer, require clean exit and exact structured receipt; remove anchor in separate fixture -> missing, other same UUID partition not accessed; re-encode same logical inputs into independent fixture store, refs/bytes equal regardless of compression. Fixture-only local durability, no fsync/power-loss claim. `workspaceDirectoryForPath` identifies grouped leaf; `workspaceClosure(root,app,{mode})` for actual apps api/game-authority/worker/web both build/runtime excludes leaf; `productionWorkspaceClosure` also excludes leaf. `resolveDevSync` for new src may return rebuild with no targets: require images/workloads empty, not mode none. Existing lockfile change rebuild semantics preserved. Diff vs planning/join baseline: only new leaf plus lock importer and accepted docs/packet artifacts; no changed old manifests/legacy hashes. Existing graph tests prove grouping and duplicate rules. No production closure changes attributed to D01; compare actual current integration baseline to avoid parallel host drift.

## 3. Joint source receipt (NOT RUN)

Acceptance lead after 01–03 plus new fixtures: from repo root, pinned Node >=24.19 <25 and pnpm repository version, offline linked dependencies, run:

```bash
pnpm --filter @offscreen/object-storage build
pnpm --filter @offscreen/document-versioning build
pnpm --filter @offscreen/document-versioning typecheck
pnpm --filter @offscreen/document-versioning test
pnpm --filter @offscreen/object-storage exec node --test test/object-storage.test.mjs test/proof-matrix.test.mjs
pnpm --filter @offscreen/documents build
pnpm --filter @offscreen/documents exec node --test test/documents.test.mjs test/library-v2-store.test.mjs test/library-v2-schema.test.mjs
node --test infra/images/common/workspace-graph.test.mjs infra/images/development/sync-plan.test.mjs infra/images/release/production-workspace-closure.test.mjs
```

Check exact existing files and prerequisites before command; if scoped dependency builds required use `pnpm --filter @offscreen/documents... build` offline (no provider/infra); no broad regression repair. Do not run legacy `s3-store.live.test.mjs`, and if existing prepared API runtime closure fixture skips absent dist, record skip and rely on explicit actual leaf exclusion; no claim all production images built. Record source SHA, exact commands, exit, test counts/skips, per-gate A1–A5/A7 outcome and resource observations. Reconcile package owner actual source status only after evidence, preserve all deferred findings. A6 [native proof](../../../../../designs/archive/document-versioning-foundation/implementation-record/NATIVE-PROOF.md) remains NOT RUN and planner-held; cannot mark E1 native or playable complete from this receipt. No automatic next work.
