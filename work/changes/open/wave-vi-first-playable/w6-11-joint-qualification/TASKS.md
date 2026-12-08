# W6-11 | Task queue

- **Base:** latest main with WVW-07/08/09 on main. For fixture/test authorship record the exact settled interface source at dispatch; refresh [SOURCE-MAP](SOURCE-MAP.md) anchors as producers land. Real execution uses actual joined prerequisites; T07 aggregate requires every W6 predecessor joined.
- **State:** commissioned under the Wave VI group; releases are in the [group register](../README.md#construction-state-and-dispatch-2026-12-07). **Selected task:** independent fixture and scenario authorship only; execution held. T01 is authored; the stack, smoke spec and browser guard are NOT RUN.
- **Contract owners:** the six ratified designs and [CONVERGENCE](../../../../designs/committee/first-playable/CONVERGENCE.md); this [CHANGE](CHANGE.md) for scope.
- **Shared locks:** `apps/web/package.json`, the root `package.json` scripts, `pnpm-workspace.yaml` catalog and the lockfile (custodian).
- **DAG (authorship):** T01 fixture/source interface → (T02 ∥ T03 ∥ T04 ∥ T05 ∥ T06) → T07. T01 setup, auth helpers, egress guards and fixture contracts can start now; T02–T06 author disjoint spec/driver files against settled interfaces while construction continues. Do not invent production hooks, duplicate DTOs or pretend fixtures execute against missing producers. T01 smoke/actual stack execution and individual scenario runs need the real applicable joined source, explicit scripted sender and synthetic authority; T07 aggregate runs only after every required predecessor join and completed assigned proof. T05/T06 own separate stacks from browser cases; serialize heavy host-resource use.
- **Common rules for T02–T06:**
  - Locators are role, label or visible text; web-first assertions; no `waitForTimeout` except where a case measures a time bound.
  - Every case creates its own users, stories and collections through the real APIs or the T01 seeders, so cases run in parallel workers.
  - A case that would need a live provider, a shared resource or a new production hook stops and is reported, never approximated.
  - A product defect is reported to its owning Change with the failing trace; this Change does not edit product source.

## T01 | Provider-free stack and Playwright harness | PLANNER-READY

- **Depth:** high (isolation and auth fixture).
- **May write:** `apps/web/playwright.config.ts`, `apps/web/e2e/{global-setup.ts,global-teardown.ts,fixtures/**,support/**}`, `apps/web/e2e/smoke.spec.ts`, `apps/web/package.json` (`test:e2e` script and `@playwright/test`, `@axe-core/playwright` devDependencies; custodian), `.gitignore` entries for Playwright output.
- **Read:**
  - [stack web, testing](../../../../../.agents/rules/stack-web.md#testing);
  - [verification, commands and environment](../../../../../.agents/rules/verification.md#commands-and-environment);
  - `packages/ai/models/test/integration/durable/fixture-server.ts:26–44` (pinned Temporal CLI and digest);
  - `packages/foundation/db/src/migrations/migrate.ts:188` (`applyMigrations`);
  - `packages/platform/authn/src/auth.ts:10–43` (`authOptions`);
  - Better Auth 1.7.5 `better-auth/plugins/test-utils` (`createUser`, `saveUser`, `getCookies({userId, domain})`).
- **Algorithm:**
  1. **Configuration.** `playwright.config.ts`: Chromium only, `baseURL` `http://127.0.0.1:<web port>`, trace on first retry, `retries: 0` locally, `fullyParallel: true`, one project per viewport where a case needs it (desktop, 320 px). No `webServer` block: the global setup owns the whole stack so it can be restarted by fault cases.
  2. **Preconditions.** Required: `DB_TEST_ADMIN_URL` (PostgreSQL 18), `CACHE_TEST_REDIS_URL` (disposable; the existing cache integration variable), `TEMPORAL_CLI` (digest checked as in `fixture-server.ts`). Any missing → the run reports NOT RUN and exits non-zero without starting anything.
  3. **Stack launcher** (`support/stack.ts`), reusable by T05 and T06:
     - creates a fresh database and applies all migrations from empty with `applyMigrations`; creates the disposable composition fixture role from W6-04 T07 and uses it as the runtime role;
     - starts the Temporal dev server on loopback with a fresh namespace;
     - starts `apps/api` and `apps/worker` (`WORKER_ROLE=story-play`) as child processes with `MODELS_TRANSPORT=scripted`, `OFFSCREEN_DEPLOYMENT=development-poc`, `OFFSCREEN_STORY_ARCHIVE=unfiltered-poc`, a fresh `BETTER_AUTH_SECRET`, fresh codec keys and local object storage in a temporary directory;
     - builds and starts `apps/web` with `next start` bound to `127.0.0.1`;
     - exposes `restart(process)`, `kill(process, signal)` and `stop()`; waits on the existing health routes, not on sleeps.
     - The child environment is an explicit allowlist. It never inherits provider keys; a provider key present in the parent environment is an error.
  4. **Egress guard.** In the browser, `context.route('**/*')` aborts and records any non-loopback request, and the fixture fails the test on any record. In API and Worker, the scripted transport plus a Node `--import` guard that throws on a non-loopback `fetch` or socket connect (the W6-07 PROOF fallback rule). Running the whole stack under `unshare --net` is preferred when PostgreSQL and Redis are reachable inside the namespace; the receipt states which isolation ran.
  5. **Session fixture** (`fixtures/auth.ts`): a separate `betterAuth({...authOptions(db, config), plugins: [testUtils()]})` instance in the test process only, over the same database and secret. `signIn(page, {name})` saves a user, takes `getCookies({userId, domain: '127.0.0.1'})` and adds them to the browser context. The API validates that cookie through its unchanged auth instance. A unit check asserts that `apps/api` and `packages/platform/authn/src` contain no `test-utils` import.
  6. **Seeders** (`fixtures/seed.ts`): call the real package APIs only (designation for the workbench, a reference collection with editions, membership changes). No SQL inserts into product tables.
  7. **Smoke spec:** sign in, open Home, see the verified empty state; the egress record is empty.
- **Test:** `pnpm --filter @offscreen/web test:e2e e2e/smoke.spec.ts` passes; with `TEMPORAL_CLI` unset it reports NOT RUN and fails; a deliberately injected `fetch('https://example.com')` in a scratch spec fails the run.
- **Stop (stack execution only):** the API or Worker cannot be booted without a production code change for testing, or the explicit scripted sender/authority predecessor is missing. Independent fixture/spec authorship continues; no new production test hook.

- **Authored (2026-12-07):** `apps/web/playwright.config.ts`, `apps/web/e2e/{global-*,fixtures/**,support/**,smoke.spec.ts}`. Precondition refusal and five harness unit checks ran. T02–T04 import `test` and `expect` from `fixtures/test.ts`.
- **Planner decision before execution:** the W6-04 composition fixture role has no AuthN or Stories grants, so it cannot be the stack's runtime role as written. Name the grants the runtime role gets.
- **Source differences:** `testUtils` comes from `better-auth/plugins` (there is no `plugins/test-utils` subpath); the harness loads AuthN and SQL packages from their owners' built trees, because web declares and may import none; a loopback gateway provides the single origin; the trace setting is `retain-on-failure`; `unshare --net` is not implemented, so the guard covers `node:net` only, not the Temporal core or UDP.
- **Assumed, to confirm against producers:** the environment names marked in `support/producer-env.ts`, the Worker entry and `/readyz`, the `/home` empty-state link text, the Temporal `set-current-version` syntax and the scripted sender wiring, which does not exist yet.
- **For T05 and T06:** one stack per disposable PostgreSQL instance.

## T02 | First-story journey and session incarnation | PLANNER-READY

- **Depth:** high.
- **Requires:** settled T01 fixture interface and relevant producer contracts for authorship; real T01 stack and corresponding assembled prerequisites for execution.
- **May write:** `apps/web/e2e/first-story/**.spec.ts`.
- **Read:** [FSX §10](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#10-proof-cases-all-not-run), [FSX §6](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#6-session-incarnation-h3-g06-cf-8); W6-09 and W6-08 PROOF.
- **Algorithm:** one spec per FSX row below, browser-driven through the real API:
  1. **Vertical journey:** anonymous draft with a 24,000-unit premise containing non-BMP characters → sign in → draft restored → quote shown → Begin → foundation → opening (production-style auto-advance) → three intentions → choose one → the next passage publishes → Journal shows exact passages and never the foundation. Afterwards a database readback asserts one story, receipt, reservation and booked charge per step, and the premise round-trips exactly (CONVERGENCE §10 item 8).
  2. **Prepared launch** from a starter template: no provider call (scripted transport call count zero) and no money record; repeated and concurrent launches in two tabs give one story per launch key (SCP §11 "Prepared launch").
  3. **Sign-in return:** OAuth-cancel and expired-session paths simulated by the test session fixture; only allowlisted return routes; 503 from `/me` is shown as unavailable, not as a logout.
  4. **Launch recovery:** abort the PUT in the browser before it reaches the server (route abort) and reload before and after `certainAfter`: `launch_unknown` with Begin disabled until the bound, then the honest outcome; close the tab mid-launch and reopen: status recovers from GET truth.
  5. **Owner tag:** request without `X-Offscreen-Owner` → 428; malformed or duplicate → 400 `web_owner_malformed`; a stale tag → 409 and `OwnerScope` clears and remounts; re-login with a soft navigation remounts with the new tag before any hydration, and no request carries the old tag (request log).
  6. **Account switch:** user A tab, then user B cookie; the old tab cannot spend, its draft and pending command are not replayed, an out-of-order response is never shown.
  7. **Two tabs, one boundary:** both choose; one admission, the loser gets 409 and keeps reading the old passage.
  8. **Quote changes:** mid-flight quote change, double click, stale or expired quote and insufficient funds (a sponsored budget set to zero): the frozen displayed cap; an affirmative refusal consumes no slot and no spend; no auto-retry.
- **Test:** the specs pass on one run and on `--repeat-each=3`.
- **Stop:** a case needs an alternate auth path in production code.

- **Authored, NOT RUN:** 22 journey cases in `apps/web/e2e/first-story/` and a harness environment matching the real API and Worker settings. A loopback S3 service is now required (`E2E_S3_*`), not a temporary directory. Cases marked `fixme` need a test-owned funding seam and authored writer replies (the whole generated journey), an anonymous draft restore (W6-09 gap), or their own stack. Database readbacks are not authored.

## T03 | Live progress, failure states and accessibility | PLANNER-READY

- **Depth:** high.
- **Requires:** settled T01 fixture interface and relevant producer contracts for authorship; real T01 stack and corresponding assembled prerequisites for execution.
- **May write:** `apps/web/e2e/live/**.spec.ts`, `apps/web/e2e/a11y/**.spec.ts`.
- **Read:** [LWP §13](../../../../designs/open/agent-streaming/E2-CANDIDATE.md#13-proof-all-not-run-provider-free); FSX §10 SSE, opening-failure and layout rows; W6-08 and W6-09 PROOF.
- **Algorithm:**
  1. **Stream truth:** with the scripted transport delaying a step, the page shows progress from one scoped SSE stream; dropping the connection (route abort of the event stream) falls back to polling for admitted work only; a reconnect gap reconciles to GET truth; provisional text is never rendered as published.
  2. **Two users, two tabs:** a second user and a revoked member see no stream data; revoking membership during a stream cuts it off; a stale cursor resets; no cross-scope cache data after a scope change.
  3. **Opening known failure:** the scripted transport returns a known failure; the page offers retry with new consent and shows the same foundation; a duplicate retry click admits once. A scripted unknown outcome shows `held`, never retry.
  4. **Funding hold:** a production-mode opening hold → Review opening cost → exactly one opening; reload while held keeps the hold.
  5. **Layout and access:** at 320 px and at 200 % zoom every control on Home, New story, Now, Journal and the archive is reachable by keyboard once, focus stays semantic, there is no auto-scroll on new passages, and loading, empty, error, held and failed states are distinct. `@axe-core/playwright` reports no serious or critical violation on each state.
- **Test:** the specs pass; the axe report is attached to the receipt.
- **Stop:** an a11y violation comes from a shared `@offscreen/design-system` primitive: report it to the UI owner; do not patch the design system here.

## T04 | Workbench and library in the browser | PLANNER-READY

- **Depth:** medium.
- **Requires:** settled T01 fixture interface and relevant producer contracts for authorship; real T01 stack and corresponding assembled prerequisites for execution.
- **May write:** `apps/web/e2e/workbench/**.spec.ts`, `apps/web/e2e/library/**.spec.ts`.
- **Read:** [DWB §10](../../../../designs/open/story-workbench/E2-CANDIDATE.md#10-proof-all-not-run-provider-free); [PLIB §9](../../../../designs/open/product-library/E2-CANDIDATE.md#9-proof-cases-all-not-run) P-02, P-06, P-08; W6-10 and W6-10b PROOF.
- **Algorithm:**
  1. **Workbench run on the real story path:** a developer in `DEV_INSPECTORS` who opted into inspection at launch opens `/dev/stories/[storyId]` during a scripted story: steps, attempts, known and unknown expense, revisions and publications show; switching tabs creates no admission and no transport call (count unchanged). An ordinary owner without designation, and a second developer on a non-designated story, get no inspection data. Revoking the designation during a preview closes the stream.
  2. **Deployment gating:** stack starts with `OFFSCREEN_DEPLOYMENT` unset, `staging` or `production`: with `DEV_INSPECTORS` set the API and Worker refuse to boot; without it the `/dev` routes return 404. With `OFFSCREEN_STORY_ARCHIVE` unset the archive routes return 404; set outside `development-poc`, the API refuses to boot (FSX archive row).
  3. **P-06:** a delayed response after a selection change, a re-login, a same-user session change and a player/developer switch show no stale body or cross-scope prefetch; 401, 404 and 503 stay distinct.
  4. **P-08 in a real browser:** a document with raw HTML, a `javascript:` link, a tracking image and a private-link probe renders as safe text; the request log shows no automatic network request.
  5. **P-02 joint half:** a source collection revoke racing a launch from the catalogue (two browser contexts, plus a direct API race repeated 20 times): one acquisition order, no second adoption on replay.
- **Test:** the specs pass.
- **Stop:** the workbench needs a production investigator capability (out of scope by DWB §11).

## T05 | Process faults across the assembled stack | PLANNER-READY

- **Depth:** high (fault injection).
- **Requires:** settled T01 fixture interface and relevant producer contracts for authorship; real T01 stack and corresponding assembled prerequisites for execution.
- **May write:** `apps/web/e2e/faults/**.spec.ts`, `apps/web/e2e/support/faults.ts`.
- **Read:** [DUR §12](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md) construction cases 2, 9, 10, 13, 15, 16; [W6-07 PROOF](../w6-07-durable-execution/PROOF.md#g02-cases); LWP §13 Redis and API restart rows.
- **Algorithm:** each case starts its own stack, drives the story through the browser or the API, injects one process-level fault, and asserts the money and publication readback. Faults are only: signals to the API or Worker process, `pg_terminate_backend` on the runtime role's connections, stopping and starting Redis, and restarting the Temporal dev server. W6-07's in-transaction hooks are not used across processes.
  1. **Worker SIGKILL during a scripted send** (scripted delay): attempt `held`, reservation held, no resend; after the operator resolution path in the fixture, `failed_known` and a retry offer in the browser (case 15). A SIGTERM instead drains to transaction B and publishes once.
  2. **Worker restart with an open Run:** a new Worker on the same build resumes; the Run binding refuses a standalone or replacement Run (case 9).
  3. **API SIGKILL between the launch commit and its acknowledgement:** reload shows the launch from status truth; a duplicate PUT with the same key returns the same receipt; start reconciliation admits once (case 10).
  4. **Connection termination** of the runtime role during publication: replay by `admission_id` returns one publication; one booked charge.
  5. **Redis stop and start, API restart:** the page keeps progress through polling, resumes SSE after restart, and no step outcome or dispatch changes (LWP).
  6. **Story erasure during a scripted send:** the open attempt is cancelled and its data deleted only after it closes; closed executions are deleted; object storage holds no blob of the story; a second user's story is untouched (case 13).
  7. **Membership revoked during a scripted send:** the in-flight step settles normally; the next decision is refused at admission with no reservation (fresh dispatch authority at HTTP level).
  8. **Held attempts and builds:** with an attempt `held`, a new Worker build version takes new Runs and the old build is not kept alive by the held attempt (case 16).
- **Test:** every case asserts zero transport calls beyond the scripted ones and exactly the expected Usage rows.
- **Stop:** a case cannot be reached with process-level faults; record it as covered by the predecessor G02 suite and re-run there in T07, never add a production hook.

## T06 | Measurement gates | PLANNER-READY

- **Depth:** medium.
- **Requires:** settled T01 fixture interface and relevant producer contracts for authorship; real T01 stack and corresponding assembled prerequisites for execution.
- **May write:** `apps/web/e2e/measure/**` (a Node driver, not a browser spec), its output under `work/changes/open/wave-vi-first-playable/w6-11-joint-qualification/evidence/`.
- **Read:** DUR §5 capacity paragraph; canon [spending and entitlements](../../../../../docs/technical/platform/spending-and-entitlements.md) M02; DWB §6; PLIB P-07; CONVERGENCE §10 item 7.
- **Algorithm:**
  1. **T0 lock-hold p99:** drive the real launch through `PUT` at concurrency 1, 8 and 32 for 60 s each, from distinct users and payers. Measure hold time as the interval from the finance advisory lock grant to commit, using the API's existing transaction instrumentation if present; otherwise a test-process sampler of `pg_locks` and `pg_stat_activity` at 5 ms. Record p50, p95, p99, max, throughput and the count of `lock_timeout` refusals. Repeat for the decision command (T0 of a continuation) and for T1/T2/B per step.
  2. **Evidence volume:** after 20 scripted stories of 10 steps each, record rows and bytes per step, attempt and story for each evidence class, and Temporal history size per Run.
  3. **P-07 volume:** seed one story with 1,000 editions through the real APIs; `EXPLAIN (ANALYZE, BUFFERS)` the archive list, document history and range read; record plans and latencies. No new index is added here.
- **Test:** the driver writes a JSON result and a short Markdown summary; rerunning on the same target gives numbers within the run-to-run spread stated in the summary.
- **Stop:** none. A number worse than the DUR estimate is a finding for Usage and the owner, not a failure of this task.

## T07 | Aggregate run and receipt | PLANNER-READY

- **Depth:** medium.
- **Requires:** T02–T06 and all required joined W6 predecessors, WVW-09 and applicable acceptance edges. Execute on one exact assembled target; do not infer acceptance from authored tests.
- **May write:** `apps/web/package.json` script `qualify:first-story` (custodian), this packet's `RECEIPT.md`.
- **Algorithm:** on one exact target SHA, in one sitting:
  1. apply the full migration stream from empty and verify that no migration was renumbered or edited since its join;
  2. run every predecessor's join gate and native suite: W6-01 to W6-10b G02, WVW-09 writer-joint, `test:agent-durable`, the W6-07b native codec suite and the DUR case 12 replay of recorded histories against the final Worker bundle;
  3. assert the production refusals: `MODELS_TRANSPORT=scripted` with a production environment, `DEV_INSPECTORS` outside `development-poc`, the archive outside `development-poc`;
  4. run T02–T06;
  5. write `RECEIPT.md`: target SHA, PostgreSQL, Redis, Temporal, Node, Playwright and Chromium versions, isolation mode, each suite with PASS, FAIL or NOT RUN, the measured numbers, and the open items that stay outside W6-11.
- **Test:** the receipt lists no case as PASS without a recorded run.
- **Stop:** any predecessor suite fails on the joined target: report to its owning Change; the receipt records FAIL.
- **T03 to T06 authored, NOT RUN (2026-12-07):** live and accessibility, workbench and library, process faults and measurement specs (`playwright test --list`: 73 tests; 4 measurement gates, all `fixme`). Fault cases need `E2E_FAULT_DB_ADMIN_URL`. The hostile-Markdown case rewrites a real response in the browser, so it proves only the renderer (accept or replace). **Also blocked:** no stack can name the fixture user in `DEV_INSPECTORS` (user ids are minted after boot), and nothing produces membership or designation revocation or story erasure.
- **First browser run (2026-12-07), scripted and synthetically funded: 39 passed, 0 failed, 35 skipped.** The generated journey (Begin, opening, one choice, next passage, Journal) and smoke pass. Run with `pnpm test:e2e` in `apps/web` with `DB_TEST_ADMIN_URL`, `CACHE_TEST_REDIS_URL`, `TEMPORAL_CLI` and `E2E_S3_*` pointing at disposable PostgreSQL 18, Redis, SeaweedFS (bucket created) and the Temporal CLI. **Skipped:** unwritten bodies (all process faults, live failure states), inspector and second-stack cases, revoke and erasure producers. **NOT RUN:** journey database readbacks, measurements, a second run for flakiness. **Findings:** a route cap below a step's reservation is admitted and then fails `cap_exceeded`; the shipped database role lacks the Usage grants the stack needs (granted only in local development setup) (see `packages/commerce/usage/test/fixtures/composition-role.ts`).
- **Local scripted play PASS (2026-12-07)** through the existing dev commands (`docs/runbooks/development.md`), in an isolated checkout: services, migrate, `dev:play prepare`, `pnpm dev`, explicit `dev:play fund`, then Begin to a second passage in a browser. **NOT RUN:** real GitHub sign-in, `dev:service` stop, restart, ps and logs, Ctrl-C shutdown, the Usage native suites using the changed role fixture.
