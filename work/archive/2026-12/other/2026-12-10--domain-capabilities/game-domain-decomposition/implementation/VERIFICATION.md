# DOM-D01 E3 | Shared assembly and qualification

**Standing:** draft, all tests NOT RUN. Source candidate `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`. Actual source/accepted design/plan/commission rechecked at execution. This is the single joint proof owner, not a duplicate schedule or an independent no-diff Change. [Group register](EPIC.md) owns edges; per-Change PROOF owns its scope. Acceptance lead runs checks on immutable actual candidate; construction children author focused test source, not redundant full runs.

## G0: planner preflight before plan release

From the actual repository root, no mutations:

```bash
git branch --show-current
git rev-parse HEAD
git status --porcelain=v1
git worktree list --porcelain
git diff --name-status 0822bd20fe1022a635a397c7f6e84bd9a0838d1f HEAD -- packages/domain/story-play packages/ai/models packages/platform/document-collections apps tools .dependency-cruiser.cjs pnpm-lock.yaml
git grep -n -w -E 'admitInTransaction|AdmitCommand|LaunchCommand|RetryCommand|OpeningStartCommand|DecisionCommand|readArchive|readArchiveEntry|ArchiveEntry|ArchivePassage|overlayGrep|OverlayGrepOptions|publishGenerated' HEAD -- apps packages scripts tools
git grep -n -w stepOperation HEAD -- apps packages scripts tools
git grep -n -E '@offscreen/story-play/(admission|worker|inspection|progress|schemas|db|workflows|reads)' HEAD -- apps packages tools scripts .dependency-cruiser.cjs
```

Compare actual names to E3 file/source map §§3–4 and cards. Production old dispatcher internal declarations plus known test callers; old archive root only; grep wrapper declaration/tests; generated wrapper actual publisher and tests; Models current known calls `execute-generation.ts:openProposalLane`, `proposal-lane.test.ts`, Play generate-step, existing barrel/type export. Also reconcile the exact changed internal interfaces before dispatch (group by path, not unbounded excerpts):

```bash
git grep -n -w -E 'sealProposal|SealContext|submitProposalOperation|SealOperation|captureBodies|storeResult|lockStepAttempt|ToolActivityInput|ActivityRuntime|StoryPlayActivities|persistAdmission|AdmissionShape|admissionShape|AdmitResult' HEAD -- packages/domain/story-play packages/ai/models apps tools
git grep -n -w -E 'launchCommand|retryCommand|admit|admitted|launchStory|openWorking|runGrep' HEAD -- packages/domain/story-play/test
```

The helper's read-only census reports the exact per-symbol path list for those interfaces; the planner reconciles callers not already owned by a card before declaring it PLANNER-READY. This local census is **not run by author**; indexed GitHub no results is not proof. Extra real caller, source drift affecting semantics, unexpected fixture behavior or conflicting active work = planner correction before affected plan readiness/commission. Mechanical import changes against decided contract can be reconciled at integration. Do not hand open-ended caller discovery to paid child. Check actual recorded source dependencies and branch/base/lock. Exact scope and source candidate must be published before independent plan review.

## G-E and G-P early repair discriminators

Author source and tests in parallel; assemble exact original-path H01/H02/Models + relevant witness migration on an isolated candidate. Run only these essential native discriminators before accepting affected repairs, not full unrelated suites. Once compiled, filtered commands from root (build first for local dependencies):

```bash
pnpm exec turbo run build --filter=@offscreen/story-play...
pnpm --filter @offscreen/story-play exec tsc -p tsconfig.test.json
pnpm --filter @offscreen/story-play exec node --test --test-concurrency=1 build/test/integration/step-custody.integration.js build/test/integration/attempt-control.integration.js
pnpm --filter @offscreen/story-play exec node --test --test-concurrency=1 build/test/integration/seal.integration.js
pnpm --filter @offscreen/story-play exec node --test --test-concurrency=1 build/test/integration/durable/attempt.integration.js build/test/integration/durable/recovery.integration.js
pnpm --filter @offscreen/models typecheck:proposal
pnpm --filter @offscreen/models test:proposal
```

`DB_TEST_ADMIN_URL` loopback disposable PostgreSQL superuser **owned by this assignment**, never existing dev/prod; `test/fixtures/postgres.ts:provision` requires no existing game_migrate/game_runtime, creates its own database/roles, applies actual history and cleans only its resources. Funded harness `createHarness` uses real Usage composition and synthetic allowance. Serial suites on same instance (fixed role names); do not run two fixtures concurrently unless independently owned instances. `TEMPORAL_CLI` absolute pinned local CLI; durable `setup.ts` and suites start actual TestWorkflowEnvironment and Worker with existing encrypted converter and script. No provider network; existing Models `test:proposal` unshares network, follow existing resource constraints. Check WSL/Docker capacity and use bounded timeouts/owned resources per verification and authority; stop only own processes and cleanup on failure. No paid provider-facing operations. No ad hoc access to existing databases or histories. If native prerequisites unavailable report NOT RUN and do not accept affected repair.

| Gate / owner                        | Essential normal result                                                                                                                                                                                      | Essential negative / fault                                                                                                                                                                                                                                                                                                                                                                                                                     | Timing                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| G-E / 03+04 (02 snapshot)           | Warm and cold Worker real acknowledged read/edit, revision zero/base and valid working revision, native clear, no marker; same effect/receipt/one-send; actual already-authorized charge or unknown retained | Result-only erasure with unchanged doc revision, source erase, marker before fresh bind/read/disclosure/edit/seal/T1, between T1/T2 unsent released, before capture/store/B, suppress terminal body, late settlement/hold unaffected; stale/rename/discard/foreign/revoked/list-only/malformed/missing/lost ACK; marker not cleared on running absent/closed or held open, exact marker compare, marker-only erasure serialized                | Early before affected acceptance, repeat only invalidated evidence on final tree |
| G-P / 05+04 (03 fence/02 canceller) | Valid empty foundation, valid rename swap and corrected selection, exact receipt, one publication; bounded selected decode/pages/lock time under actual 60s/90s/attempt limits                               | Rename/create subset collision, colon/NUL/invalid path/direct passage collision/aggregate cap; stale/erasure/revocation, codec busy; stalled preflight cancel, local deadline, lock wait, before-first and after-first write abort, confirmed rollback no new seal/effect/receipt, matching/different receipt, lost COMMIT ACK unknown, after committed ACK applied, no late cancel into reused connection. No duplicate funding or generation | Early before affected acceptance                                                 |
| G-M / 03 Models                     | Same pinned native step, one send, recorded policy, final charge and output                                                                                                                                  | Unsent release, unknown, cost/quantity/deadline, exact binding, late settlement and erased result unchanged; no lifecycle dummy or ignored argument                                                                                                                                                                                                                                                                                            | Early mechanical interface and paid path proof                                   |

H02 clock/timing values are selected budgets, not measured durations; use finite short injected test budgets for deterministic timeouts, retain actual native signal and real SQL/codec. G-E history economics: measure actual encoded history and maximum snapshot/cumulative bytes, largest tool batch, useful near-soft-8MiB step cutoff; 120 tools and <=120 unique working observations, no increased cap or silent truncate. G-P measure actual representative and worst permitted exact metadata enumeration/decoded bytes/lock hold. If native assumption fails stop affected repair; no fallback store/engine or bypass. Existing erasure may not recall a pre-marker authorized send; prove no _new_ T2 after marker and correct settlement, not instantaneous network revocation. No proof based solely on mocked status or missing server ACK.

## Joint final candidate: focused existing suites and exact footprint

Once semantic source and relocation integrated, run on exact immutable revision. Scope filters and package commands are verified from current `package.json` files; execute sequentially where generated `dist`/`build` outputs or fixed DB roles collide. Do not run full unrelated repository verification by habit; record baseline failures accurately and stop for material safety/compatibility failures.

```bash
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@offscreen/story-play... --filter=@offscreen/api... --filter=@offscreen/worker...
pnpm --filter @offscreen/story-play typecheck
pnpm --filter @offscreen/story-play test
pnpm --filter @offscreen/story-play test:integration
pnpm --filter @offscreen/story-play exec node --test --test-concurrency=1 build/test/integration/durable/*.integration.js
pnpm --filter @offscreen/models typecheck:proposal
pnpm --filter @offscreen/models test:proposal
pnpm --filter @offscreen/models typecheck:step-invoker
pnpm --filter @offscreen/models test:step-invoker
pnpm --filter @offscreen/document-collections test
pnpm --filter @offscreen/document-collections test:integration
pnpm --filter @offscreen/db-migrations check:history
pnpm --filter @offscreen/db-migrations check:schema
pnpm --filter @offscreen/db-migrations test
pnpm lint:deps
pnpm --filter @offscreen/api typecheck
pnpm --filter @offscreen/api test
pnpm --filter @offscreen/api test:integration
pnpm --filter @offscreen/worker typecheck
pnpm --filter @offscreen/worker test
pnpm --filter @offscreen/web typecheck
pnpm --filter @offscreen/web test
pnpm --filter @offscreen/web build
pnpm repo:footprint --base 0822bd20fe1022a635a397c7f6e84bd9a0838d1f
```

Confirm package names, scripts and exact current API integration resource runbook at review. API HTTP/Worker/Web checks use existing provider-free fixtures only; inherited browser/funded activation remains separate. Current `apps/api/package.json:test:integration` invokes first-story-http test using compiled Story Play test fixtures. Read that maintained setup and existing runbook before execution; if actual environment is not owned/disposable, hold that test, not permission to use dev. No new browser E2E suite or provider call beyond existing assigned proof. `check:schema` must be a read-only comparison; do not invoke migration generation. Retain `pnpm lint:deps` exact authority/closure; run targeted formatting/lint on changed files using current repository config, no mass unrelated formatting.

| Gate / owner     | Oracle                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G-A / 00+01      | Real funded launch, decision, explicit/auto opening, known-cleared retry, prepared authored launch; exact replay/different intent and current member check before live quote; command-key barrier with second connection waiting; current input invalid no writes, one slot and correct Usage/attempt counts; prepared no attempt/no Usage; DB constraints, canonical bytes and rollback/unknown unchanged. Actual witness dispositions E3 map §3.  |
| G-W / 02 + 00    | Real native workspace create/read/edit/move/delete/discard/selection; same shared transaction receipt order and known-no-effect/unknown behavior; stale CAS, rename/recreate/discard, concurrency, partial/abort/aggregate grep/search and exact disclosure; no extra write path or wrapper.                                                                                                                                                        |
| G-R / 05+06 + 00 | Actual Journal and current exact Archive document/history API, committed foundation metadata separately, existing read authorization and revocation/reader-only/no private drafts; Inspection dev-only grants/audit and disabled/absent-preview behavior, existing event schemas; preserve old meaningful witnesses not obsolete DTO.                                                                                                               |
| G-I / 06         | Actual build/typecheck, curated ten exports, no old /admission or /worker or legacy symbols, no private write export, no browser/Workflow server imports, no new cycle, same native registered names and host role wiring. All 16 table declarations once, exact migration/registry/snapshot/schema/grants and lock keys, no migrations/lockfile/dependencies change. Compare current source and emitted closures; independent built-result review. |

Final census repeat G0 retired symbol and subpath commands against candidate HEAD; old names may remain in historical docs or honest low-level raw test helper `insertAttempt` only, not production paths or compatibility aliases. Check `git diff --name-status 0822bd20fe1022a635a397c7f6e84bd9a0838d1f HEAD -- packages/foundation/db/migrations pnpm-lock.yaml` empty and actual check:schema/history output; no generated migration to satisfy check. Inspect actual updated Play README, direct command->writer->workspace->publication->read path, prepared and recovery, developer inspection. No arbitrary LOC target. Reuse early evidence only when exact relevant source/tests/config match; rerun affected discriminators when source changes invalidate it. Report measured footprint, current path/import graph and limitations.

## Activation and remaining proof (not waived)

G01 Activity input/output wire changes under same names; before any activation prove old-history compatibility/mixed-version replay OR safe genuinely quiescent replacement: no relevant open/pending-start executions/tasks, controlled start/schedule, existing financial holds/evidence preserved. E3 source construction and provider-free qualification do not authorize actual replacement. G03 permanent publication-refusal disposition and recovery capacity remain existing publication/recovery owners; no auto retry/clear holds, no discarded sealed evidence. Existing Wave V/VI joint native/browser/funded obligations remain open, not accepted by E3. Record durable limitations in owning README/technical owner; preserve pass 01 M01–M04. No live operations, funded provider calls or deployment.
