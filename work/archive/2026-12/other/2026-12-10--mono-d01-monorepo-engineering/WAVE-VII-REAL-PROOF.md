# MONO-D01 | Real workspace qualification receipt (2026-12-06)

**Standing:** owner-operated isolated experiments; not independent native execution by designer, ratification, production qualification or release authorization. Reviewed source `44ec32954f317e920166e3190ccd0e1a796eb245`. Planner refresh `baab6829d29e4b37128cd98f9e402491eed37d2b`: 28 descendants, 75 changed paths; only executable source drift is four HOR-LEG-01 tool deletions and root-command-surface negative-test additions; no manifest/lock/CI/app/package changes in the comparison. Incoming branch was inspected at `99bc9b8db097ae26528bc101de5d36f2a459662c`; current published Wave V tip `26a3e2d2ff14b8e6140b3ddc5ffcf17d5308ae39` (separate source, no integrated native claim). Local dirty state and operational resources unobserved by designer.

## Provenance and custody

Owner WSL receipts inspected directly. Uploaded archive hashes below refer to bytes received in this chat; the continuation records the earlier locally generated archive digest `75d5afbd55340bf23ff42348dc3a1dbf1fb0f70a594bbe4a96cd8bc77d4a1024`, which differs from the uploaded original archive bytes. No claim of byte-identical ZIP transport; final probe's recorded prior **summary** digest matches the uploaded continuation summary exactly. No raw secrets or local account paths included here. Keep original logs and source runners in owner evidence custody.

| Receipt                              | Commands | Received archive SHA-256                                           |
| ------------------------------------ | -------: | ------------------------------------------------------------------ |
| `mono-d01-real-qkj_ltn5.zip`         |       40 | `accd11065a98ca9dee4228a97d9b1e5a72f9ef53f69309b8aa7d846167dd20ff` |
| `mono-d01-resume-ujf_9cl_.zip`       |       48 | `4a5a3da5cf2b7768c12905a4c7528c244d0b3f9fb670764dbca733f8dbe9493e` |
| `mono-d01-file-closure-en52pnvs.zip` |       13 | `cb2ba1be7e58278c3b1c1f12654883dc8f6549713bdfb847aef77250c8482f6b` |

Pins: Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, Nx/Conformance 24.1.1, dependency-cruiser 18.9.0. Original frozen install and both candidate installations reported success; original candidate YAML link inspection failed, then fresh offline installation corrected it. First continuation's analyzer configuration contained unsupported `enhancedResolveOptions.symlinks`; corrected pinned schema uses top-level `preserveSymlinks: false`. All three experiments retained source checkout and live resources untouched according to runner output. No Docker, database, Temporal server or paid provider proof performed. Exact source runner digests (as received):

- `mono-d01-real-workspace-proof-2026-12-06c.py`: `1104cdfacecad249d5c4299eef4e84ae28b1487d18e128e8c10dbc65be7c7bc2`
- `mono-d01-resume-real-2026-12-06d.py`: `a4a6976b9070913b0627613dcbc68f605667692992841b5f4fcf2dd90b35141c`
- `mono-d01-file-closure-proof-2026-12-06e.py`: `4d1535b1df8e0d4e8e8bed3b183175178665e20ae0080bb8b7931b5bea18d2be`

## Adjudication

- Original baseline vs experimental lock: 1,132 vs 1,360 package records; 1,136 vs 1,362 snapshots. This is the combined Nx + Conformance + dependency-cruiser footprint, not Nx alone. Existing direct versions retained but five existing importers changed peer-resolution contexts (api, web, authn, authn-web, api-integration). Candidate peer check reports ESLint 10.10.0 outside declared support of @tanstack/eslint-plugin-query 5.91.2 and eslint-plugin-react-hooks 7.0.1; these were already installed at baseline. Investigate separately, not proof Nx introduced them. Production adoption blocked until existing runtime lock resolution is preserved or separately reviewed/qualified.
- Both real Authn cache hits restored exact SHA-256 `3c83ac6485795982724571377327078ea1b7ba377c09fe80e8666d7a018f28c8`; Turbo retained orphan, Nx removed orphan. Nx tested against candidate lock, not original dependency parity. Fresh plain `tsc` after deleting sentinel source retained original test hash `99ee253f874c8dd61b009078f2660de354d48a34e8dee242b69ef661484f123d` and stale test executed. Scheduler alone cannot cure fresh compile emission.
- All six executable target sets match after excluding nonexistent-script placeholders: build 18, typecheck 29, test 38, web-fast 3, non-web-test 36, web-build 3. This is graph/plan parity, not full CI execution or equivalence of all task hash semantics.
- Real affected UI/config/rename agree (2/21/2 selected non-root projects respectively); root Node pin selected no executable Turbo typecheck tasks vs Nx 19 project targets in tested configurations. Missing refs were rejected in synthetic proof. Turbo can declare global dependencies; complete global/lock/new/deleted-workspace and CI classifier parity remains required.
- Native project rule: Nx baseline passes its single tested packages-to-app rule; negative retags API integration test project, detecting its intentional edge to API. Turbo baseline emits 28 diagnostics in API integration (18) and verification (10), legacy relative imports and undeclared pg/playwright. Turbo negative additionally detects tagged app deny. These are useful distinct diagnostics; do not conclude Conformance supplies equivalent declaration/relative checking or all family rules. Retagged negative is an enforcement specimen, not a recommendation to reclassify the tool.
- Next production builds succeed for schema, server-root and DB client import variants, with standalone output. Existing ESLint accepts schema and rejects direct server-root/DB imports. No proof of secret leak or inclusion after tree shaking. Native Next is not the architectural policy guard.
- Existing real test-only Agent Turn Workflow bundles using pinned Temporal Worker 1.24.0 (1,820,784 characters); existing direct and planted transitive node:fs negatives fail with unsupported scheme. Workflow replay, Activity/provider closure and actual future production Workflow not qualified.
- Turbo API/Web prune both exit 0 and preserve workspace manifests, catalog-bearing workspace config, Drizzle patch and lock structure. No frozen install in pruned tree, real image runtime, non-root or migration CLI proof. No Nx packaging replacement tested.

## Actual Authn file reachability

Final probe source candidate commit `08c741e73bfd714ed4f265947c839ede3c0b58d0`, candidate lock SHA-256 `5de23d03a2b0ea2d9fb4c74c472b6a75ba1abe37da746ff7cb410c957b8845d9`. Analyzer `--output-type json` reports exit 0 for all cases; adjudicate `summary.violations` and actual resolved paths, not process status. Production error reporter/refusal must be independently tested on the adopted rule set. All ten expected diagnostics/allowances observed, including two distinct relative-source cases. Scope is a planted Web client entrypoint and real compiled Authn, following workspace realpaths and stopping traversal at external node_modules. The test-only rule targets the temporary route, not every client/server file in the repo.

| Case            | Expected rule(s) / observed behavior          | Violations |
| --------------- | --------------------------------------------- | ---------: |
| schema          | none                                          |          0 |
| type-only       | none                                          |          0 |
| root            | protected-authn-closure                       |          5 |
| db              | protected-authn-closure                       |          1 |
| barrel          | protected-authn-closure                       |          2 |
| dynamic         | protected-authn-closure                       |          1 |
| require         | protected-authn-closure                       |          1 |
| private         | unresolved                                    |          1 |
| relative        | private-authn-source, protected-authn-closure |          2 |
| relative-schema | private-authn-source                          |          1 |

Schema resolves to `packages/platform/authn/dist/src/schemas.js`; type-only edge is erased in runtime scan (separate type-contract checks still required). Barrel negative records the path from planted page via `bridge.ts` to `packages/platform/authn/dist/src/db/tables.js`. Dynamic import and require each report the intended DB target with their dependency kind. Private package subpath is unresolved; relative schema source import resolves but violates `private-authn-source`, so safe content cannot bypass the public export. This does not certify third-party transitive closure, browser conditional exports in general, computed imports, every workspace, protected Workflow roots or production CI gate.

## Remaining proof and disposition

Do not repeat the successful experiments absent relevant source/config drift. Recommend Nx as scheduler with native project metadata/conformance and narrowly scoped dependency-cruiser, retained ESLint/exports/native Next and Temporal checks; compare the small Nx+analyzer tool-only lock closure with the credible Turbo+analyzer fallback. Before freezing: resolve lock peer drift, explicit deployment packaging/migrator closure and current owner/caller reconciliation. Before acceptance: clean fresh outputs and serialize overlapping writers; actual CI gate and complete boundary positive/negative policy; full frozen pruned build/install/runtime as applicable; replay under durable owner; independent review and owner ratification. Preserve A1/A2/B1 and B2 deferred. No construction or retirement commission follows from this receipt.
