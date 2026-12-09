# SPG-01 | Proof and acceptance

Commands verified against `d451115475a97449c3948ff8f68ba9356891cf6d`; refresh scripts at commission. All tests NOT RUN by ChatGPT. No live keys, calls, production/owner dev database or Temporal, activation, secrets. Cursor owns focused unit/offline native tests and structure gate; owner/acceptance lead owns real DB, full builds and suites, Temporal, heavy proof unless separately delegated. Report exact candidate SHA, command, exit, pass/fail/skip and cleanup; no inherited PASS claim.

## Preconditions

Dedicated clean Change worktree, dependencies from current lockfile. Build deps with `pnpm exec turbo run build --filter=@offscreen/story-play...`; for Story Play durable tests use `pnpm exec turbo run build --filter=@offscreen/worker...` (existing traced-tree harness uses this). Serial builds/tests, shared output. Native Models scripts use `unshare --user --map-root-user --net`, `env -i` and existing timeouts; if unavailable, NOT RUN, no network-enabled substitute. `TEMPORAL_CLI`: verified local pinned 1.10.1 executable, test-owned ephemeral server, no download/shared namespace. Story Play/Usage fixtures require `DB_TEST_ADMIN_URL` on explicitly admitted disposable PostgreSQL only. Story Play `test/fixtures/postgres.ts` creates/drops its own generated database/roles, including forced database drop. Verify local identity and ownership before run; never point at real/dev data. Fixtures clean only their own resources, no shared restart/prune. Follow infra rule. H06 uses deterministic barriers and separate connections. A timeout is a stop, not PASS; materially insufficient timeout needs justified revised bound, no automatic retry.

## Worker checks

Every card: root `pnpm check:structure`; `--prune` only to shrink fixed inherited debt when gate asks; no control changes. After appropriate build, Models affected unit files `cd packages/ai/models && node --test test/unit/<affected-file>.test.mjs`. T02: `pnpm --filter @offscreen/models typecheck:proposal`, `test:proposal`, `typecheck:step-invoker`, `test:step-invoker` (180s native bounds). T03: `test:openrouter-generation` (60s) and existing receipt/native tests. Story Play/Usage units from respective package: `pnpm exec tsc -p tsconfig.test.json`, then `node --test build/test/unit/steps.test.js build/test/unit/execution-activities.test.js` (Story Play) or actual added Usage unit witness. If shared compile needs T06 migration, record NOT RUN until combined gate, do not weaken contracts. After T06, Models build/typecheck/test and Story Play/Usage typecheck/test via `pnpm --filter <package> <script>`; their test scripts rebuild output, not concurrently. Native scripts retain network isolation.

## Joint acceptance: exact assigned proof

| Claim / owner | Command and fixture (after dependency builds) | Required discrimination |
| --- | --- | --- |
| T01 / Usage | `cd packages/commerce/usage; pnpm exec tsc -p tsconfig.test.json; timeout --kill-after=10s 600s node --test --test-concurrency=1 build/test/integration/composition.integration.js` (G02, unset G02_ONLY) | Exact Run/task/attempt/binding; settled only; mismatches/missing facts, ack vs resume, late conflict, sibling scope, no writes, publication still separate. |
| T04/T05/T06 / Story Play + Usage | `cd packages/domain/story-play; pnpm exec tsc -p tsconfig.test.json; timeout --kill-after=10s 600s node --test --test-concurrency=1 build/test/integration/content.integration.js build/test/integration/step-custody.integration.js build/test/integration/live-finality-qualification.integration.js` | H01–H06 real custody and offline live-mode evidence. Matching/different digest, erased/pending, B lost ack/refusal/conflict, existing optional-delta result normalization (class optional until B), atomic charge+promotion, SQL-only trace. |
| H06 / Story Play | same step-custody suite | Pause decode: unrelated finance commits BEFORE barrier resumes; incident/erasure/mark between reads; wrong newest try/Run/key/binding/digest; exclusive scope prompt refusal; denied/commitUnknown discards; no retry authority. Separate connections, not sleeps. |
| T02/T03 / Models | `pnpm --filter @offscreen/models typecheck:proposal && pnpm --filter @offscreen/models test:proposal`; same `typecheck:step-invoker` / `test:step-invoker`; `test:openrouter-generation` | Pinned adapter, all terminals and messages; validation, caps, exact byte consumption; cutoff after serialization and during consume; one send, 10s/2s cleanup; sticky identity/late evidence; registration before snapshot, exact zero vs absent. |
| AGF-05 / Models + Agents | `pnpm --filter @offscreen/models typecheck:agent-turn && pnpm --filter @offscreen/models test:agent-turn` (180s) | Native turn, terminal/continuation, bounded failure/fixture admission and wire counts. Modeled finance, not real Usage proof. |
| AGF-06 / Models + Agents + Temporal | `pnpm --filter @offscreen/models typecheck:agent-durable && TEMPORAL_CLI="$TEMPORAL_CLI" pnpm --filter @offscreen/models test:agent-durable` (300s) | Native composition, Run/history/replay, no extra POST, uncertainty, late settlement, cancellation. Existing specimen gates. |
| Story Play durable recovery | after Worker build, `cd packages/domain/story-play; pnpm exec tsc -p tsconfig.test.json; timeout --kill-after=15s 900s node --test --test-concurrency=1 build/test/integration/durable/recovery.integration.js build/test/integration/durable/attempt.integration.js` | Cases 1,2,6,9,11 and cancellation readback; actual Usage, no extra send, known charge survives invalid/erased output, proven-unsent only. Replay retained pre-change history specimens affected by Workflow branch; missing fixture blocks that proof, return to planner. |
| Final regression / acceptance lead | `pnpm --filter @offscreen/models test`, `pnpm --filter @offscreen/story-play test`, `pnpm --filter @offscreen/usage test`, respective `typecheck`, actual affected integration suites above | Focused repro of inherited failures vs baseline; no waiver of indispensable checks. No full repeated native campaign per card. |

Durable Story Play tests are nested, not included in its ordinary top-level integration glob. Do not substitute traced-tree for recovery/AGF. `run-traced-tree.sh` separately scoped, no permission to mount owner's checkout or run Docker cleanup. No new H06 load campaign; Usage production concurrency target separately owned. Preserve actual sanitized Temporal settlement/lookup emission via focused report/Activity witness derived from old candidate; no decoder/config activation.

## Atomic retirement and review

Coordinator runs:

```sh
git grep -n -E 'stepOperation|StepOperationPorts|LaneObservation|AttemptRef|SettlementResult|UnresolvedReason|HoldReason' -- apps packages tools docs
pnpm repo:footprint --base <actual-starting-main>
git diff --check
pnpm check:structure
```

Inspect regenerated Models declarations, barrel, other genuine consumers, source/test/docs. No obsolete production lane; historical evidence references may stay, shared native types stay. Verify no schema/dependency/quality-control changes. No requirement dropped to make gate green.

Independent built-result review exact candidate: inspect actual outcome sequencing, one-send fence, evidence authentication, SQL-only B and recovery, Run/erasure, retirement and meaningful retained simplification. All indispensable proof required; correct blocking findings together. Reconcile actual target/main under lock, target-copy gate and proportionate merged-tree checks. Failed indispensable check stops push. Archive, record exact SHA, clean worktree retirement. Source integration is not live activation/full gameplay qualification. Outstanding live opening hold, unbound-attempt recovery, erasure authority, database operating conditions, HTTP/browser journey and operator visibility/decoder remain separately owned.
