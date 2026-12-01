# D04-E1-01 | ordered task cards

Proposed; predecessor none (root). All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Create isolated workspace package | PROPOSED

- Requires: none (root). Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/package.json`, `packages/domain/campaign-authority/tsconfig.json`, `packages/domain/campaign-authority/src/contracts/index.ts`, `packages/domain/campaign-authority/src/server/index.ts`, `packages/domain/campaign-authority/src/persistence/index.ts`, `pnpm-lock.yaml`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `pnpm-workspace.yaml`; `packages/foundation/document-versioning/package.json`; `packages/foundation/document-versioning/tsconfig.json`.
- Algorithm: Create private package, exact export targets and temporary empty indexes where not yet constructed. Use selected deps, strict NodeNext config and scripts; update only intended importer via pnpm lockfile-only install; no new workspace glob or host binding.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: No root or wildcard export; no D02/D05/D06 or app dependency.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01 obligations and stop reason.

## T02 | Implement strict decoded commands | PROPOSED

- Requires: none (root); T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/src/contracts/identity.ts`, `packages/domain/campaign-authority/src/contracts/commands.ts`, `packages/domain/campaign-authority/src/contracts/index.ts`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §1`; `packages/domain/campaign-authority/PHYSICAL.md §2`; `packages/story-interface/src/story-launch.ts`; `work/designs/open/campaign-scene-authority/specimens/request-codec.mjs`.
- Algorithm: Implement exact scalar/UUID/int/ref validators and discriminated request DTO/tuple parser, exact canonical bytes and cap. Retain optional absence vs null/empty hints, preserve NUL/CRLF and full prompt. Explicit exports.
- Test/source gate: From root: pnpm exec turbo run build --filter=@offscreen/campaign-authority...; inspect compiled portable exports (no Node/DB imports). P01 final vector tests in Change 17.
- Negative: Reject malformed Unicode, wrong ref, extra key, changed key shape, over-cap; no legacy alias.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01 obligations and stop reason.
