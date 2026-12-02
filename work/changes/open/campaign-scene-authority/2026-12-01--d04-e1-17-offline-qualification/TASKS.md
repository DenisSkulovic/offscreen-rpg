# D04-E1-17 | ordered task cards

READY (dependency-gated), commissioned; predecessor D04-E1-05, D04-E1-15. All tasks serial within this Change. DEPTH=PATCH, exact target and ownership per CHANGE.md. Parent launches one bounded worker at a time; no discovery/re-architecture. Use selected implementation contracts and actual source anchors; new D04 paths are planned predecessors, not source at planning baseline. Each card ends with compact receipt.

## T01 | Build remaining server codec and fixture tests | COMMISSIONED

- Requires: D04-E1-05, D04-E1-15. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/codec.test.mjs`, `packages/domain/campaign-authority/test/fixture-contract.test.mjs`.
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§1,6`; `packages/domain/campaign-authority/FIXTURE.md §§2–3`; `packages/domain/campaign-authority/CUSTODY.md §4.2–4.4`; actual joined 02 portable test files; group PROOF §1.
- Algorithm: Reuse the 02-owned portable vectors read-only. Exercise actual compiled named tuple/parser/bounds, getters/proxy/holes, exact server capture/digest equivalence to independent canonical string/UTF-8/SHA, every retained pair/null variant, full compatible prospective row incl both slots and event headroom, plan/source/fact/title. Build codec.test.mjs and fixture-contract.test.mjs only; no copied validators or fake PG.
- Test/source gate: Source gate only: exact file/export and decided semantics review; no runtime claim. Final offline build/P01 and assigned native scenario remain downstream.
- Negative: Malformed/crossed/oversized/private fields, optional absence vs null, forged tags/pairs, oversized whole rows, getter/proxy invocation, raw errors mistaken for known refusals.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/source P07 obligations and stop reason.

## T02 | Extend isolation and execute full P01/source P07 | COMMISSIONED

- Requires: D04-E1-05, D04-E1-15; T01 source postcondition. Verified worktree and explicit commission.
- May write: `packages/domain/campaign-authority/test/isolation.test.mjs` (extend 02 portable tests, preserve and rerun their predicates).
- Must not write: other Changes, unlisted source/config, actual host integration, private user data or real provider path.
- Read: `work/changes/open/campaign-scene-authority/CONSTRUCTION.md §§1,6`; `packages/domain/campaign-authority/FIXTURE.md §§2–3`; `packages/domain/campaign-authority/CUSTODY.md §4.2–4.4`; `tools/db-migrations/test/schema-registry-identity.test.ts`; group PROOF §1 (EDGE-PKG), `scripts/repo-tools/module-graph.mjs` and existing negative fixture in `module-graph.test.mjs`.
- Algorithm: Verify the joined 02 portable receipt and existing isolation.test.mjs Node/Vite/graph checks; extend that test only with full component registry/export/host absence and actual D04 server production import edges, private fixture/custody and registry discriminators from group PROOF §1. Re-execute all six test files plus assigned registry/graph checks. No duplicate portable test or weakened predicate, no app edits, no new dependency; offline only, no fake PG or actual browser evidence.
- Test/source gate: From root: pnpm exec turbo run build --filter=@offscreen/campaign-authority... --filter=@offscreen/db-migrations...; pnpm --filter @offscreen/campaign-authority exec tsc -p tsconfig.fixture.json; pnpm --filter @offscreen/campaign-authority test; pnpm --filter @offscreen/db-migrations test. Run `node scripts/repo-tools/module-graph.mjs --json` and `node --test scripts/repo-tools/module-graph.test.mjs` from root; check exact group PROOF §1 portability and graph gate (Vite subprocess owned by isolation.test.mjs). Record actual counts and failures, not design specimen counts.
- Negative: Forged tags/pairs, oversized whole rows, private fixture export/host or fx registry fail; SQL closure, copied or aliased codec, unresolved named import or browser-target external fail.
- Stop: any material mismatch, unsafe boundary or failed assigned proof; return exact file/symbol and evidence, no speculative workaround.
- Receipt: changed paths, commit/base, source postcondition, exact focused commands/counts if run (otherwise NOT RUN), remaining P01/source P07 obligations and stop reason.
