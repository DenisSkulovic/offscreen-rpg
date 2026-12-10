# MONO-D01 | Lock and release compatibility receipt (2026-12-06)

**Standing:** owner-operated disposable experiment, reviewed source `44ec32954f317e920166e3190ccd0e1a796eb245`; planner refresh `8ea9247a2e37d5a83485ed36e0f41dd591a8ae36`. No ratification, commission, image build or live mutation. The compare from published dossier `d657be20394511fa48a48f03ab37678e79fbdcc6` to refreshed main contains 24 descendants and no matching app/package/tool/script/infra/CI/manifest/lock changes. Local working tree not observed.

## Evidence and adjudication

Received `mono-d01-lock-release-0pax9diq.zip`, SHA-256 `9825ba46d3b6b075f6fa55466f5b3c59fbcbbe4046955296dc52eb5e921bfe04`; runner `mono-d01-lock-release-proof-2026-12-06g.py`, SHA-256 `9f0df75bf8cb6cd681b222e6274680d1dcb5a3831bbcad50f85c4988cad6d7d3`. Read raw stdout, summary and lock JSON/YAML independently; 23 recorded commands. Node 24.19.0, pnpm 11.19.0, Turbo 2.10.13, Nx/Conformance 24.1.1, dependency-cruiser 18.9.0. No new runtime execution by planner.

| Configuration | Package records | Snapshots | Existing non-root importer changes |
|---|---:|---:|---:|
| Baseline | 1132 | 1136 | 0 |
| Nx + Conformance (runner label nx-only) | 1342 | 1346 | 7 |
| Nx + Conformance + dependency-cruiser | 1360 | 1362 | 7 |
| Dependency-cruiser only | NOT QUALIFIED | NOT QUALIFIED | unknown |

The seven changed entries are identical in both successful experimental resolutions: Better Auth in API, Authn, Authn Web, API integration; Next in Web and Authn Web; auth CLI in Authn devDependencies. Five affected importers. Direct version/specifier unchanged. Both experimental snapshots expose the chain `@nx/conformance` -> `@nx/js` -> `babel-plugin-macros@3.1.0`, newly present in Next 16.3.5 peer resolution and associated Better Auth contexts. Existing package metadata for retained keys unchanged, but two common snapshot records change (including @emnapi/runtime optionality); removed keys and different snapshots must not be equated to an unchanged runtime tree. The experiment does not isolate Nx core from Conformance; do not attribute all 210 added records to core. Analyzer-only resolution fails `ERR_PNPM_NO_OFFLINE_META` for tslib@2.8.1 via Next/sharp/@emnapi/runtime optional dependency; not evidence of analyzer incompatibility. Existing peer-policy warnings remain a separate qualification matter.

| Pruned release build | Baseline package records | Combined candidate records | Workspace importer set |
|---|---:|---:|---|
| API | 818 | 1070 | same six including root |
| Web | 771 | 1026 | same seven including root |

All four prune commands exit 0. Combined pruned lockfiles retain Nx, Conformance and dependency-cruiser root dependencies, +30.8% API and +33.1% Web records; build-lock counts are not image size, installed dependency count or runtime memory. No evidence that actual runtime contains those tools. Actual frozen installs all timed out (each logged ~600 seconds); logs begin `Verifying lockfile against supply-chain policies` followed by repeated registry DNS `EAI_AGAIN`. The runner used `--offline --frozen-lockfile --ignore-scripts` inside a network namespace; offline did not prevent policy metadata requests for changed pruned locks. The installer did not reach a demonstrated successful build. This is a proof setup failure, not a package/build defect or release compatibility PASS. The runner should have stopped at first shared failure. No Docker build/run, non-root execution, migration CLI/journal qualification, DB, Temporal replay or full CI run. Do not retry the same matrix or weaken supply-chain verification to obtain a green result.

## Decision consequence and next gate

Nx remains the leading scheduler on actual task/cache evidence. The Conformance dependency burden and overlap with dependency-cruiser are now material: qualify minimal Nx core plus focused analyzer first; add Conformance only for a demonstrated remaining required project-level rule not covered by the simpler maintained tools. This is a candidate refinement, not a decision to drop required enforcement. Core-only plus analyzer lock resolution, declared family/cycle/manifest policy and diagnostic error behavior remain unproven. Retain the current production graph and scheduler until review, owner ratification and exclusive cutover. If minimal candidate fails parity or creates disproportionate dependency/packaging cost, retain Turbo with qualified analyzer and B2 safe output policy. Do not create a custom package manager or disable peer/supply-chain policy globally.

For release, retain the current `turbo prune --docker` packaging utility and exact migration Job contract as the proposed first migration route; no second task scheduler in the adopted path. Consider pnpm deploy only with verified injected package, frozen closure and SQL/journal asset behavior. Pinned pnpm source `https://github.com/pnpm/pnpm/blob/v11.19.0/pnpm11/releasing/commands/src/deploy/deploy.ts` requires injectWorkspacePackages for shared-lock deploy; legacy fallback sets frozenLockfile false. Qualification requires one real candidate lock, normal public registry policy metadata verification under scrubbed credentials, then offline application build/test and artifact assertions; fail on first shared precondition error, bound retries/time, do not repeat baseline already qualified at same scope. Where current baseline itself has not completed install/build, qualify it once and distinguish baseline failure from candidate regression. No user-operated repeated proof requested at this checkpoint. Settle current-source caller dispositions and independent review before cutover; assign necessary native release acceptance to the authorized qualification boundary, not a speculative service deployment.
