# DOC-D01-01 | source and custody map

Baseline `420376d23ddf3ff02f44bcc6448eed00f1ac973b` (published main). Reviewed v2 candidate `b289dd5c357d4d90590b1fd36ba2381f110700e9` unchanged; current committee receipt persisted. Actual tree contains 11 TS runtime files, 8 unit test files, two fixture files and one child-process integration test; legacy isolation test not discovered by package tests. Current app manifests declare neither DOC nor OBJ. Existing runtime source and tests unchanged since reviewed design; local worktrees, untracked source, in-flight obligations and old storage not observable to planner.

All rows below are relative to `packages/foundation/document-versioning/` before move, proposed `packages/foundation/text-versioning/` after move. No worker may expand this map by guessing.

| Current anchors | Decided v2 edit |
|---|---|
| `src/model.ts`, `src/validation.ts:readExact`, `src/logical/logical-record.ts:encodeRecord/decodeRecord`, `src/logical/canonical.ts` | Replace semantic content model with `TextRevisionRef`, `TextRevision`, `TextVersioningError` and limits. New `src/revision.ts` owns capture, exact header/body and ref/hash; obsolete v1 logical/validation code retired only after H01. |
| `src/encoding/{delta,physical,adaptive}.ts` (`encodeDelta`, `applyDelta`, `parseEnvelope`, `inflatePayload`, `chooseEncodingWithDeltaEncoder`) | Retain binary wire format and algorithm. Adapt shared types, fixed errors, textId/format equality and reference validation; distinguish writer internal failure. No new codec. |
| `src/storage/origin.ts:genesisKey/keyFor/getByKey/putPhysical` | New v2-only key prefix; cap raw bytes before copy; preserve error translation and immutable conditional PUT. |
| `src/storage/revision-reader.ts:reconstruct/readVerified/readGenesisWinner` | Adapt logical v2 decode and ref; no kind/schema comparisons; bounded one-hop verified anchor. |
| `src/document-versioning.ts:withAdmission/doCreate/doRevise/doRead/doCompare`, `src/index.ts` | Rename service file and class; primitive input capture, no-op exact text, one readback, sanitized fixed errors, no compare; explicit root exports. |
| `test/fixtures/memory-origin.mjs`, `test/unit/{logical-codec,adaptive,delta,physical,revision-store,revision-races,cross-storage-isolation,history}.test.mjs` | Adapt fixtures and tests to exact raw text; preserve independently authored hash/byte oracles, trace bounds, races and fault injection. Remove JSON-only assertions with explicit rationale, not equivalent safety tests. |
| `test/integration/portability.test.mjs:12,18,35–36` | Both root fixture import and child built path change to OBJ testing subpath and `dist/testing.js`; child returns exact text/hash, real fresh process. |
| `verification/legacy/isolation-app-closure.test.mjs` | Historical topology fixture outside default discovery. Preserve immutable historical evidence; do not revive its removed legacy runtime topology. Exact placement/disposition recorded after H01 tracked census. |
| `package.json`, `tsconfig.json`, root `pnpm-lock.yaml`, `packages/README.md` | Rename only after H01; normal workspace glob already covers new leaf; regenerate lock importer through pinned pnpm, no new dependency. Update actual package inventory row; do not rewrite historical accepted provenance. No app build/runtime closure changes. |

**Other owners:** OBJ `src/object-storage.ts`, `src/index.ts`, `src/s3-object-storage.ts:isNotFound`; DOC uses only get and conditional put, never exists. Existing OBJ source lacks agreed missing/settlement semantics; H02 remains. OBJ owns `./testing` export, exact source handoff required before dependent fixture changes. `content-packages/src/shared/markdown-metadata.ts:stableNamespacedDocumentId` is nonstandard v5-shaped SHA-256; `src/world/import.ts:readWorldImportDirectory` strips initial BOM; neither is an admitted DOC runtime caller. Do not mutate their identities or importer in this Change. See permanent DOC README for ownership and trigger.

## H01 — required exact local evidence

Read-only Git census at actual local main (not a source implementation assignment): record HEAD, status paths, worktree branch/HEAD, all branch refs and the exact tracked matches in the target. Commands:

```bash
git rev-parse HEAD
git status --short
git worktree list --porcelain
git for-each-ref --format='%(refname) %(objectname)' refs/heads refs/remotes/origin
git grep -n -e '@offscreen/document-versioning' -e 'foundation/document-versioning' -e 'document-versioning/v1' -- .
git grep -n -e 'LocalObjectStorage' -e '@offscreen/object-storage' -- packages apps scripts infra tools
```

Run only in authorized repository; review output locally, share classifications and nonsecret source anchors, not credentials or document content. `git grep` exit 1 can mean no matches, not a failure; do not infer absence on other errors. Classify live imports, active test/tool/CI/build filters, package/lock imports, documentation owners, historical artifacts and unpublished/in-flight refs; planner owns exact residual path edits. Inspect affected in-flight branch refs using read-only Git, not checkout/reset. Require actual old bindings and custody records: legacy dev/release stores, any Compose/filesystem/remote bindings and retained backups or staged refs known to the custodian. For each, provide origin/context and namespace classification (no secrets), evidence of disposable retired vs retained/recoverable vs unknown, actual published/staged ref obligations, operator authority and receipt. Historical qualification cleanup is evidence only for that disposable fixture. No blanket live listing or inventory operation is commissioned. If records cannot establish a conclusion, request separate scoped read-only inventory authority; do not probe arbitrary live endpoints. Unknown is not empty. Confirm no active dependency/reference and no retained v1 obligation before planning retirement. If retained obligations exist or inventory unresolved, return to DOC owner for explicit compatibility decision; no source removal, new adapter or migration on this packet. Preserve old physical data irrespective of source decision.

**Release criterion:** actual H01 custody/caller receipt recorded and planner refreshes exact external write list, package/lockfile/module graph, relevant OBJ contract and fixture export; review then determines Ready. No other owner or worker may infer clearance from this document. Current evidence status: H01 OPEN, H02 OPEN, v2 proof NOT RUN.
