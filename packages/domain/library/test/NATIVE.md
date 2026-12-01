# Native qualification runner (LIB-E1-12)

**STATUS: NO NATIVE RESULT EXISTS.** A2, A3, A4, A5, A6, A7 and A8 (journey and restart) are all **NOT RUN**. Nothing in this repository records a native outcome. The runner has never been executed against a real target; offline tests use fake dependencies and local node children only. A missing, held or skipped discriminator is never PASS.

The runner is a local, owner-run tool. It has no cleanup, provisioning, credential-discovery or default-target path. Cleanup is a separate owner operation (see below).

## Prerequisites (operator, not the runner)

- Clean topological build, then `pnpm --filter @offscreen/library run build:fixtures` (compiles `test-dist/`).
- An owner-provisioned disposable PostgreSQL 18.7 container and an owned retained SeaweedFS Deployment (CONSTRUCTION 5.1), an absolute **manifest** file, a 0600 **credentials** file, and an operator authorization binding the manifest digest, source SHA and permitted phases.
- One manifest per case/group. A manifest that has a journal is never reused: `run` refuses (`run-already-allocated`). Stress uses its own separate manifest and database.

## CLI

All commands run from the repo root. The manifest path must be absolute.

```
pnpm --filter @offscreen/library exec node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase preflight
pnpm --filter @offscreen/library exec node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase run --group <A2|A3|A4|A5|A6|A7|journey|stress>
pnpm --filter @offscreen/library exec node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase run --case <case-id>
pnpm --filter @offscreen/library exec node test/native-runner.mjs --manifest <absolute-authorized-manifest> --phase resume --group journey
```

Stress additionally requires `--journey-manifest <absolute-path>` (the separate retained-body journey manifest; the runner recomputes its digest and passes it to the stress host, which refuses a shared database). No other flags exist; `--phase cleanup` is a usage error.

Why this shape: the strict manifest schema cannot carry a selection, so a minimal explicit `--case`/`--group` flag selects exactly one named case or group per invocation. None, both, repeated or unknown selections exit 2 before any file read, connection or subprocess. `--help`, import and invalid arguments never connect or spawn.

### Phases

- `preflight`: identity only (repo/SHA clean, docker inspect/df, read-only SQL identity, Kubernetes identity). Takes no selection.
- `run`: preflight, owned migration (existing `applyMigrations`), journal, bounded owned `kubectl port-forward`, supervised worker for the selection, exit receipt, per-case receipt. Needs preflight+migrate+run+restart permissions (restart is required for the journey; without it A8 stays HELD).
- `resume`: only for the journey, only against the original journal, receipt and the same selection. Other selections refuse (`resume-unsupported-selection`): budgets are never replayed. Needs preflight+run (+restart if still pending). If the holder is unknown it refuses until the operator proves termination.

### Journey restart flow (supervisor-owned)

First worker runs pre-restart steps and exits; the supervisor records its exit receipt, sets `pendingRestart`, reads and verifies the Deployment, applies a JSON patch (`test /metadata/uid`, `test /metadata/resourceVersion`, add the template annotation `offscreen.library-proof/restart=<nonce>-<phase>` preserving other keys), runs `kubectl rollout status --timeout=120s`, verifies old pod gone/new ready pod, same Deployment/Service/PVC/PV and port (`restarted` preflight), starts a new owned forward on the same port, then a new worker (fresh executor id, stopped-holder receipts) runs post-restart steps. A pre-restart step that is not PASS never triggers a restart; remaining steps are HOLD `not-run`.

## Exit codes

0 PASS; 2 usage/selection refused; 10 guard refused; 11 worker nonzero; 12 direct worker refused; 13 hold or run failure (holder unknown); 14 compiled cases absent; 15 HOLD; 16 FAIL.

## Manifest and authorization

Manifest `library.native-target.v1` (strict, no unknown fields, no secrets): `{format,sourceSha,nonce,authorizationId,repoRoot,postgres:{containerId,imageId,host:'127.0.0.1',port,dbName,role,systemIdentifier,databaseOid,dataDir,mountSource,mountDestination},storage:{context,clusterUid,namespace,namespaceUid,deploymentName,deploymentUid,containerName,imageId,serviceName,serviceUid,podUid,replicaSetUid,servicePort,localPort,retainedVolumes:[{pvcName,pvcUid,pvName,pvUid}],deploymentId,scopes:[{scopeId,bucket,region,endpoint,namespaceDigest}]},credentialsFile,resource:{postgresMemoryBytes,postgresDiskBytes,storageMemoryBytes,storageDiskBytes},permissions:{preflight,migrate,run,restart},manifestDigest}`. `nonce` is 16 lowercase hex; database/role `offscreen_lib_<nonce>`; namespace `offscreen-lib-<nonce>`; buckets `lib-<nonce>-<NN>`; endpoint `http://127.0.0.1:<localPort>`. `manifestDigest` is the SHA-256 of the canonical array in CONSTRUCTION 5.1. Credentials file: regular file, mode 0600, not a symlink, strict `{postgresPassword,storage:[{scopeId,accessKeyId,secretAccessKey,sessionToken?}]}`. Authorization fields: `authorizationId`, `sourceSha`, `nonce`, `manifestDigest`, `permissions.*`. Phase permission is never inferred from a prior phase.

## Cases and groups

| Group | Proof | Cases | Needs |
| --- | --- | --- | --- |
| A2 | LIB-A2 | 4 (`a2-*`) | seedHistory, origin counts |
| A3 | LIB-A3 | 10 (`a3-*`) | seedOpening/seedReference (implemented), seedMixedSuccessor, substituteAuthorization, origin counts |
| A4 | LIB-A4 | 23 (`a4-*`) | seedMutationStage, origin counts |
| A5 | LIB-A5 | 8 (`a5-*`) | seedAdoptionStage, origin counts |
| A6 | LIB-A6 | 15 (`a6-*`) | seedCapacityStage, origin counts |
| A7 | LIB-A7 | 1 (`a7-catalog-registry-exact`) | origin counts |
| stress | LIB-A7 | 5 tiers (`a7-plan-*`), SQL only | separate manifest, `--journey-manifest`, free-disk observation |
| journey | A8 | 9 pinned steps (PROOF 2) | step executors, restart permission, origin counts |

`--case` accepts any single non-plan case id from the table. The independent groups A2-A7 are listing/reporting labels only: `--group A2`..`--group A7` is refused (`independent-case-target-required`, exit 2) before any manifest read, connection, migration or subprocess; run each case separately. An individual `a7-plan-*` tier is refused with `stress-group-required`; the five tiers run only through `--group stress`. Valid groups are exactly `journey` and `stress`. `runNativeSelection` also refuses a `cases` selection that is not exactly one case.

Isolation: every case gets a fresh database and manifest. A retained allocation is never reset or reused for another case. Group-level status is reported from the independent per-case receipts only, never from one shared run. Fixture writes use test-only `nativeWritePolicy` (`test/fixtures/native-policy.ts`) through managed transactions.

## Status semantics

- **PASS**: every declared discriminator was actually observed with its expected value.
- **FAIL**: an observed mismatch or an executor error.
- **HOLD**: anything missing: an absent discriminator, an unimplemented seed or origin probe (reason `hold:seed-unimplemented:<member>` / `hold:origin-probe-unimplemented`), a skipped/not-run step, a deadline, an unknown holder. HOLD is nonzero and never PASS, even if a case body swallowed the underlying refusal.
- A group is PASS only if it has cases and all are PASS. The journey is PASS only if all nine steps are present, ordered and PASS.

## Retained evidence

- Journal `<manifest>.journal.json` (0600, atomic, no credentials/payloads): manifest digest, nonce, source SHA, `pendingRestart`, `holderUnknown`, phases with start/end/outcome, at most 16 executor exit receipts (`executorId`, `exitReceiptId`, phase, exit code, signal, manifest digest).
- Receipt `<manifest>.receipt.json`: selection (bound before allocation), source SHA, target ids (nonce, manifest digest, authorization id), commands (argv summaries), timings, worker exit receipts, and per case: status/reason, observed values, SQL row counts, per-scope origin counts, negative results, resource observations. Journey receipts add the pre-restart steps and the restart step (old/new pod UID, whether the patch was applied).
- Deadlines: barrier 15 s, loopback case 25 s, run 45 min, port-forward ready 15 s, SIGKILL 5 s after SIGTERM; the exit of the owned child is awaited, and a timeout is HOLD with uncertain remote effect.
- Resource limits: PostgreSQL memory at most 2 GiB; at least 8 GiB free; at most 6 GiB observed growth; storage memory at most 768 MiB; PVC 2 GiB. Stress phase at most 15 min.

## Cleanup (separate, not a runner flag)

`validateCleanupAuthorization` (compiled `native-target.js`) is a pure guard that checks an operator cleanup request against the original manifest and returns a plan. The runner never deletes anything and never cleans up on failure. Cleanup is NOT RUN until a separate owner operation with its own receipt verifies the exact container id, namespace UID and PV UID and unchanged neighbors.

## What is still not implemented (every affected case is HOLD)

Seed members that refuse with `seed-unimplemented`: `seedHistory`, `seedMixedSuccessor`, `substituteAuthorization`, `seedMutationStage`, `seedAdoptionStage`, `seedCapacityStage`. Implemented: `seedOpening`, `seedReference`.

Other open items: (1) no counting origin handler exists, so `originCounts` refuses `origin-probe-unimplemented` and every case needing origin counts is HOLD (a counting proxy cannot sit on the manifest port without changing the "same port" rule: planner decision); (2) the nine journey step executors are not written, so the journey is HOLD `no-executor`; (3) the real worker host construction (`buildWorkerHost`), real SQL sessions, real kubectl/docker calls and the restart against a real cluster are source-only and unexercised.
