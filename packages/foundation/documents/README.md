# Campaign documents

`@offscreen/documents` owns immutable, content-addressed campaign documents and
published manifests. The first adapter stores private runtime objects beneath an
explicit local root such as `data/documents`; live campaign data never belongs in
the source tree.

Documents contain a validated envelope and a Markdown body. A manifest maps
stable document IDs and friendly logical paths to exact object hashes. Updating a
document writes a new object and manifest; it never overwrites an old version.
PostgreSQL selects the published manifest root atomically with admitted changes.
`offscreen.scene-checkpoint.v1` (`stateSchemaVersion` 1) uses the same adapters.
`putSceneCheckpoint` and `readSceneCheckpoint` verify the hash and reject a
mismatched or missing object. An S3 failure is `unavailable`. It does not write
the local store. The SQL selector is `story_scene_checkpoint` in `@offscreen/db`;
this package does not insert that row.

Reusable world and rule libraries use separate immutable manifests over the same
object store. Rule manifests contain a compact orientation, topic/heading
metadata and an exact executable-adapter identity. They make rule evidence
cheap to discover but never make Markdown executable; application mechanics
must still validate through the matching adapter.

The adapter accepts only hashes when resolving physical objects. Logical paths
are validated, relative navigation labels and are used only during bounded
export. `exportPublishedRoot` writes into a caller-selected empty destination
using exclusive creates, including `manifest.json` and `checksums.json`.

Authored world, rule, and start directories are imported by
`@offscreen/content-packages`. Campaign instantiation of a start package is
owned by `@offscreen/story-engine`. This package keeps the manifest codecs and
the content-addressed store. Authoring steps are in
[Content package authoring](../../docs/runbooks/content-package-authoring.md).

## Relation to selected successors

This package still carries earlier canonical-document grammars, Library v2 trie/index
machinery, scene-checkpoint storage, and world/rule/start package manifest
representations from the pre-renewal tree. The selected successor components are
**D01 Document Versioning** (`@offscreen/document-versioning`) and **D02 Library**
(`@offscreen/library`). Their adoption and migration are separate planner decisions;
this README describes current survivors only.

## Tests

Fifty-eight offline scenarios across eleven flat `test/unit/*.test.mjs` files
import compiled production exports from `dist/`. The package `test` script builds
production TypeScript, then runs:

```bash
pnpm --filter @offscreen/documents typecheck
pnpm --filter @offscreen/documents test
```

(`test` script: `pnpm run build && node --test test/unit/*.test.mjs`.)

| Area | File |
| --- | --- |
| Canonical documents, structured docs, corruption, passages | `test/unit/document-store.test.mjs` |
| World, rule, start package manifests | `test/unit/package-manifests.test.mjs` |
| `createDocumentStoreFromEnv` / S3 env parsing | `test/unit/document-store-config.test.mjs` |
| Immutable read cache decorator | `test/unit/document-read-cache.test.mjs` |
| Library index integrity and edits | `test/unit/library-index-integrity.test.mjs`, `library-index.test.mjs` |
| Library trie, paging, v2 schema/store | `test/unit/library-trie.test.mjs`, `library-page.test.mjs`, `library-v2-schema.test.mjs`, `library-v2-store.test.mjs` |
| Scene checkpoint v1/v2 | `test/unit/scene-checkpoint.test.mjs` |

**Not discovered by the ordinary test script:**

| Artifact | Location | Notes |
| --- | --- | --- |
| Library v2 workload benchmark (1 scenario) | `verification/bench/library-v2.bench.mjs` | Retained timing gate; expensive. `canonicalBytesForNewNodes` counts `hashCanonicalJson` string length, not actual canonical serialized bytes — the reported byte metric is misleading and must not be read as verified storage consumption. |
| ENG05 legacy S3 document-store probe (2 scenarios) | `verification/legacy/s3-store-probe.mjs` | **Not authorized for execution.** Performs real network S3 operations (`ensureBucket`, object writes); no cleanup; does not establish current native qualification. No npm script exposes this path. |

Tests use injected in-memory S3 clients and disposable `mkdtemp` directories with
`test` `t.after` cleanup where filesystem roots are created. They do **not** contact
live S3, run the benchmark, or substitute for ENG05/native object-storage qualification.

**NOT RUN** in the frozen development baseline unless workspace dependencies are
installed locally; this operation does not execute package tests.

## HOR-D02 test-housekeeping receipt (2026-12-02)

Bounded owner exception on primary `main`. Relocated mixed `test/s3-store.live.test.mjs`
into offline `test/unit/document-store-config.test.mjs` (config scenario) and retained
legacy probe `verification/legacy/s3-store-probe.mjs` (two network scenarios, not
runnable via `pnpm test`). Split `documents.test.mjs` into `document-store` and
`package-manifests`; moved nine other suites under `test/unit/`; benchmark to
`verification/bench/library-v2.bench.mjs`. **58** offline + **1** benchmark + **2**
legacy probe = **61** original scenarios preserved. Production `src/` unchanged.