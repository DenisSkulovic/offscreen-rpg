# NEXT-E1-21 | Qualification-source correction

**State:** Done (source) 2026-11-30 on `implementation/nextjs-foundation`; injected/pure checks PASS; native qualification NOT RUN. **Base:** `b9b0c2baac28864c9230089500f3db4cf04e2b7e`. Target `implementation/nextjs-foundation`; worktree `change/next-e1-21-qualification-source-correction`. [Group](../../../../../designs/archive/nextjs-foundation/implementation-record/README.md). Owner-assigned correction after the twenty archived Changes; no new architecture or readiness committee. No install, Docker/Kubernetes, DB reset, paid call, native qualification or main merge.

## Scope (owner assignment 2026-11-30)

1. api-integration compilation: direct `@offscreen/cache` workspace dependency (package.json and the lockfile importer, hand-edited, versions preserved); `library-batch-read.test.ts` asserts the known third entry.
2. One shared API compatibility fence: `apiCompatibilityRequirement` used by `planEdgeGeneration`, the new `preflight-api-compat` command (install.sh, under the edge lock, before credential/migration/deploy mutations) and the engine; `runPreparedCli` consumes the owner-private receipt through `loadApiCompatibilityReceipt`; no issuance, no bypass flag.
3. Qualification validates the prepared-directory parent as well as child directories and files.
4. Q4 read-only native proofs: adverse markers, log-canary scan with positive detector control, synthetic invalid credential sends.
5. Focused injected checks; DER-E1-04 fixture ownership and the Docker incident record preserved.
