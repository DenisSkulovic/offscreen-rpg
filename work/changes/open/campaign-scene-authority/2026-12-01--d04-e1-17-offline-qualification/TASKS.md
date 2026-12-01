# D04-E1-17 | ordered task cards

Proposed; predecessor D04-E1-05, D04-E1-15. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Build request, receipt and scene codec tests | PROPOSED

- Requires: D04-E1-05, D04-E1-15. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/commands.test.mjs`, `packages/domain/campaign-authority/test/receipts.test.mjs`, `packages/domain/campaign-authority/test/scene.test.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §6`; `packages/domain/campaign-authority/PHYSICAL.md §§2,5`; `packages/domain/campaign-authority/PLAYER-SEAM.md §§2–3`; `work/designs/open/campaign-scene-authority/specimens/request-codec.mjs`; `work/designs/open/campaign-scene-authority/specimens/player-seam.mjs`.
- Algorithm: Use actual compiled named ESM imports from `@offscreen/story-interface/narrative-campaign` and independent literal golden strings/hashes, full escaped/CJK/NUL input and strict request/receipt/scene/current/history/collection shape; tests from selected matrix, no copied implementation-as-oracle.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Malformed/crossed/oversized/private fields, optional absence vs null, read-only historical false.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/source P07 obligations and stop reason.

## T02 | Build server codec, fixture and isolation tests | PROPOSED

- Requires: D04-E1-05, D04-E1-15; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/codec.test.mjs`, `packages/domain/campaign-authority/test/fixture-contract.test.mjs`, `packages/domain/campaign-authority/test/isolation.test.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§1,6`; `packages/domain/campaign-authority/FIXTURE.md §§2–3`; `packages/domain/campaign-authority/CUSTODY.md §4.2–4.4`; `tools/db-migrations/test/schema-registry-identity.test.ts`; group PROOF §1 (EDGE-PKG), `scripts/repo-tools/module-graph.mjs` and existing negative fixture in `module-graph.test.mjs`.
- Algorithm: Exercise actual compiled named tuple/parser/bounds, getters/proxy/holes, exact digest, every retained pair/null variant, full compatible prospective row incl both slots and event headroom, plan/source/fact/title, graph registry/export/host absence. Implement the actual compiled Node and Vite browser-target probe and manifest/graph positive/negative checks in group PROOF §1; use existing isolation.test.mjs (no app edits, no new dependency). Offline only; no fake PG or actual browser evidence.
- Test/source gate: From root: pnpm exec turbo run build --filter=@offscreen/campaign-authority... --filter=@offscreen/db-migrations...; pnpm --filter @offscreen/campaign-authority exec tsc -p tsconfig.fixture.json; pnpm --filter @offscreen/campaign-authority test; pnpm --filter @offscreen/db-migrations test. Run `node scripts/repo-tools/module-graph.mjs --json` and `node --test scripts/repo-tools/module-graph.test.mjs` from root; check exact group PROOF §1 portability and graph gate (Vite subprocess owned by isolation.test.mjs). Record actual counts and failures, not design specimen counts.
- Negative: Forged tags/pairs, oversized whole rows, private fixture export/host or fx registry fail; SQL closure, copied or aliased codec, unresolved named import or browser-target external fail.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/source P07 obligations and stop reason.
