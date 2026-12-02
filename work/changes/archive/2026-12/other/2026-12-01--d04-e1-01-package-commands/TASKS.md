# D04-E1-01 | ordered task cards

READY, commissioned; predecessor none (root). All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Create isolated workspace package | PROPOSED

- Requires: none (root). Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/package.json`, `packages/domain/campaign-authority/tsconfig.json`, `packages/story-interface/src/narrative-campaign/index.ts`, `packages/story-interface/package.json`, `packages/domain/campaign-authority/src/server/index.ts`, `packages/domain/campaign-authority/src/persistence/index.ts`, `pnpm-lock.yaml`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `pnpm-workspace.yaml`; `packages/foundation/document-versioning/package.json`; `packages/foundation/document-versioning/tsconfig.json`; `packages/story-interface/package.json` and `tsconfig.json` (existing package/export layout).
- Algorithm: Create private SQL-dependent package with only server/persistence exports and its two temporary empty indexes; add declared @offscreen/story-interface workspace dependency. In existing story-interface add only exact narrative-campaign subpath export and temporary index.ts from CONSTRUCTION §1. Preserve every other export/dependency and existing tsconfig (including future joined narrative-wire export). Update only D04 importer via pnpm lockfile-only install under shared writer custody; no new workspace glob or host binding.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No root/wildcard or domain ./contracts export; no reverse dependency from story-interface/web, no graph exception, no D02/D05/D06 or app dependency.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01 obligations and stop reason.

## T02 | Implement strict decoded commands | PROPOSED

- Requires: none (root); T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/story-interface/src/narrative-campaign/identity.ts`, `packages/story-interface/src/narrative-campaign/commands.ts`, `packages/story-interface/src/narrative-campaign/index.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `packages/domain/campaign-authority/PHYSICAL.md §2`; `packages/story-interface/src/story-launch.ts`; `work/designs/open/campaign-scene-authority/specimens/request-codec.mjs`.
- Algorithm: Implement exact scalar/UUID/int/ref validators and discriminated request DTO/tuple parser, exact canonical bytes and cap. Retain optional absence vs null/empty hints, preserve NUL/CRLF and full prompt. Explicit exports.
- Test/source gate: From root: pnpm exec turbo run build --filter=@offscreen/campaign-authority...; inspect actual compiled narrative-campaign subpath via Node named import from D04 package (no Node/DB imports in pure leaf). Run root `node scripts/repo-tools/module-graph.mjs --json`; apply PROOF §1 gate. Portable P01 vectors/browser-target compilation at 02 completion; full P01 at 17.
- Negative: Reject malformed Unicode, wrong ref, extra key, changed key shape, over-cap; no legacy alias.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01 obligations and stop reason.
