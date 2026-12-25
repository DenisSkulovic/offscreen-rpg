# Backend concerns nobody owns yet

**Verdict.** The fuses are mostly in: database, Redis, object storage and provider calls have deadlines, request bodies are capped, both processes drain, logs carry no content, commands can be repeated safely, images are pinned and installs are locked. One real defect can be read in the running code: a participant with a story page open makes every API shutdown time out and exit as failed, against API-65. Money warnings are written with `console` and reach no log store. The release definition would strand in-flight Workflows if the Worker were turned on. The rest is rules that hold today only by habit, and release matters that can wait. Nothing here needs a new service or paid tool.

FACT = read in the source at `d005de2ce6` plus the working tree, on 2026-12-25, or read at the linked page. JUDGMENT = mine. Nothing was run except `pnpm audit --prod`. Not repeated here: SQL layout, folders, requirement format.

## 1. Real defects

### D1. An open event stream holds the API drain to its deadline (High for API-65, small fix)

- FACT: API-65 says "Open event streams end without a payload when the drain begins" (`apps/api/REQUIREMENTS.md:307`).
- FACT: nothing does that. `ConnectionDrain.release` ends a socket only when it has no response in flight (`apps/api/src/host/connection-drain.state.ts:70`), and a stream's response never finishes. No `beforeApplicationShutdown` or `onModuleDestroy` closes subscriptions. Story Play is closed in `onApplicationShutdown` (`modules/story-play/story-play.providers.ts:33`), which Nest runs after the HTTP server has closed. Nest 12 ends a stream on socket close, not on app close, and `forceCloseConnections` is not set. A subscription ends only on abort or a refused recheck (`story-play/src/watching/progress/subscription.state.ts:29-61`).
- Scenario: open a story page, stop or restart the API. `app.close()` waits 20 s, `api shutdown forced` is logged, exit code 1, the database pool is never closed by its hook (`host/api-host.service.ts:100-178`). In Kubernetes this is every rollout with a reader.
- FACT: no test opens a stream during a drain (`apps/api/test/host/connection-drain.integration.ts`). The tests titled API-65 for streams only show that Nest's signal ends a subscription.
- Confidence: from reading; not run. No local log was kept to confirm it.
- Fix: a failing drain test with one open stream, then abort open streams when the drain begins (both `story-events` and `dev-events`).

### D2. Money and settlement warnings never reach the log store (Medium)

- FACT: model execution reports refused settlements, a misconfigured spend route, a lost provider id and failed image storage with `console.error` or `console.warn` (`model-execution/src/calls/budget/call-budget.service.ts:192,218,320`, `images/image-job.service.ts:159,269,283`, `reconciliation/cost-reconciliation.service.ts:165`; billing `membership.service.ts:95`). The Worker exports only its Pino records; observability has no console capture.
- Scenario: Usage refuses a stated cost, the reservation is charged instead (`image-job.service.ts:159`). The line is in one process's stdout. It is not in the log store, has no trace id, and nobody is told. The [runtime evidence rule](../../../../.agents/rules/runtime-evidence.md) then cannot be followed.
- FACT: `story-play/src/story/story-host.client.ts:25,38` also prints the raw `error` object, against "never exception messages, SQL or parameters" (privacy invariants). JUDGMENT: I found no current host path that reaches it (the API catches first, `story-runtime.service.ts:147`), so it is a trap, not a leak today.
- Fix: the package takes a diagnostic sink from its host (the Worker already has `RoleLog`, WRK-36). Add `no-console` for server source.

### D3. Turning the release Worker on would strand Workflows (latent; blocks that step)

- FACT: the Worker always uses Worker Versioning, pinned (`apps/worker/src/host/queue/task-queue.service.ts:93-100`). Development sets the current version itself (`scripts/dev-actions.sh:664-676`). The release definition has no such step, and rolls pods with `maxSurge: 1, maxUnavailable: 0`, which removes the old build (`infra/kubernetes/charts/storyhand/templates/_helpers.tpl:51-56`, `worker.yaml:45`). An attempt run may live 24 h (`recovery.rules.ts:15`).
- FACT: [Temporal](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning): pinned Workflows need their version's Workers until they finish; new ones start only on the Current or Ramping version; rainbow deployment is recommended for pinning.
- Scenario: first rollout, no Current version, so no new Workflow is served. Later rollout, a run pinned to the removed build has no poller until it times out.
- FACT: replicas are 0 and there is no Worker image, so nothing fails today.
- Fix (decide before the Worker is deployed): either a step that sets the current version and keeps old builds until drained, or plain (unpinned) rolling updates guarded by replay tests. JUDGMENT: for one owner and runs of minutes, the second is far simpler. Temporal prefers versioning, so this is a real choice.

### D4. Already owned elsewhere (do not open again)

- 28 advisories in production dependencies (2 critical, 10 high), re-run today, same numbers: [HEALTH-18](../../repository-health/health-18-dependency-advisories/ISSUE.md).
- No Workflow replay test: [HEALTH-20](../../repository-health/health-20-workflow-replay/ISSUE.md), six histories ready. JUDGMENT: do it first in that epic; it is the only guard for D3's second option.

### D5. Small mismatches

- FACT: WRK-20 says the drain deadline exceeds the longest execution bound. The start check is only `> STEP_DEADLINE_MS` (5 min, `apps/worker/src/config/env.schema.ts`), while Activity ceilings are 30 and 10 min (`story-play.workflow.ts:14,45`). The turn stops itself at 5 min, so the harm is small; the statement or the ceilings should change.
- FACT: the server rule requires a deadline on every outbound call. API calls to Temporal (`story-runtime.service.ts:115`, `story-workflow.client.ts`) set none of their own.

## 2. Every edge and its limit

| Edge                        | Limit today                                                          | Where                                       | Gap                                                |
| --------------------------- | -------------------------------------------------------------------- | ------------------------------------------- | -------------------------------------------------- |
| HTTP headers / request      | 10 s / 30 s; keep-alive 65 s                                         | `apps/api/src/app.ts:32`                    | No bound on handler time (each call bounds itself) |
| HTTP body                   | 64 KB; story start and Stripe webhook 256 KB; no compression         | `http/request-pipeline.module.ts`           | none                                               |
| Rate                        | 300/min/route; story work 20/account, 60/address; auth 30/address    | `http/limits/rate-limit.rules.ts:8`         | none                                               |
| Event streams               | 2 per user and story, 20 per process, recheck 15 s                   | `progress.service.ts:13`                    | The 21st reader on a process gets `429`; D1        |
| Database pool               | max 5, connect (and queue wait) 2 s, idle 30 s, life 30 min          | `db/src/connection/database-config.*`       | See pool arithmetic                                |
| Database statement          | statement 10 s, client 11 s, idle in transaction 10 s                | same                                        | No `lock_timeout` (covered by statement), accept   |
| Migration                   | connect 5 s, statement 60 s, lock 2 s                                | `db/src/migrations/`                        | none                                               |
| Redis                       | command 100 ms, connect 500 ms, queue 256, socket idle 30 s          | `cache/src/command.client.ts`               | none                                               |
| Object storage              | 30 s per call, one attempt                                           | `object-storage/src/call-deadline.state.ts` | none                                               |
| Stripe                      | 20 s, 2 retries with idempotency keys, API version pinned            | `billing/src/billing.module.ts:18`          | none                                               |
| Model calls                 | step deadline 5 min plus stream cut-off; send once                   | `models/src/execution/step/`                | none                                               |
| Image provider / cost reads | 30 s / 30 s budget                                                   | `images/src/fal/`, `reconciliation/`        | none                                               |
| GitHub sign-in              | library default                                                      | `better-auth.client.ts`                     | Not set; not verified                              |
| Temporal client             | SDK default                                                          | `story-runtime.service.ts:115`              | D5                                                 |
| Activities                  | start-to-close and retry set on every one; heartbeat on the paid one | `story-play.workflow.ts`                    | none                                               |
| Worker concurrency          | 20 Activity, 40 Workflow slots                                       | `apps/worker/src/config/env.schema.ts`      | 20 slots share 5 connections                       |
| Shutdown                    | API 20 s in a 30 s grace; Worker 360 s + 30 s in 420 s               | chart `api.yaml`, `worker.yaml`             | D1; WRK-58 asks "below", the sum equals the grace  |
| Memory                      | pod limits set                                                       | chart templates                             | none for now                                       |

## 3. Topics

Each line: FACT, then JUDGMENT, the rule today, and what to do.

**Shutdown.** FACT: both processes own their signals, bound the drain and exit nonzero when forced. The webhook processes after answering, untracked (`billing-webhook.controller.ts`); the claim expires in 1 min and a sweep retries. JUDGMENT: good apart from D1. Rule: requirements only. Add R1.

**Overload and back-pressure.** FACT: bounded pool, Redis queue, stream limits, slots, rate limits; streams pull only while the socket accepts bytes (`event-stream.state.ts`). No load shedding. JUDGMENT: enough. Not now.

**Pool arithmetic.** FACT: release sets no `DB_POOL_MAX`, so API 5 and Worker 5; doubled during a surge; billing CronJob 5; migration 1 or 2; `max_connections` 100. Temporal's own pools are not set or counted, and its platform is not built. JUDGMENT: fits. The system requirement already asks for this count, but no place holds it. Add R2.

**Queries and index health.** FACT: no `pg_stat_statements`, `log_min_duration_statement` or `log_lock_waits` anywhere; query durations are traced in development only. JUDGMENT: a slow query in release would be invisible. Cheap to turn on log thresholds in the release cluster; do it with the release work. Plans and missing indexes were not checked (no database).

**Workflow versioning.** FACT: the server rule offers "`patched`/worker versioning" without choosing (`stack-server.md:74`). Temporal recommends replay testing before rollout ([safe deployments](https://docs.temporal.io/develop/safe-deployments)). Add R3 with D3's decision. Payload size is handled (claim check). The local release installer sets 3 days retention; TMP-3 (not built) asks it in values.

**API compatibility.** FACT: `openapi.json` is checked current by test (API-81); nothing flags a removed field. The one consumer parses answers with strict schemas (`packages/web/http/src/answer.ts:37`, `responses.schema.ts`), so even an added field makes an already-open old page answer `malformed_response`, though the system requires old and new to run together during a rollout. JUDGMENT: no harm until there is a deployment with users. Not now, but record the trigger (N1).

**Response leaks.** FACT: `DescribeRoute` checks only the handler's type (`route-description.mapper.ts:26-33`); TypeScript lets extra properties through from a variable. Some owners parse their answer (Admin, catalogue, session); story reads and collections do not (`collections.controller.ts` sends the result minus `kind`). JUDGMENT: no leak found; the strict browser parse would catch one on a route the browser reads. The system rule says strict public schema, so prove it: R4.

**Repeatable commands.** FACT: start by client key, choice by passage and option (SP-22), retry (SP-41), illustration (SP-209), webhook by event id, Admin by command id in the path. JUDGMENT: covered. Rule exists for activities, not for routes. Add R5.

**Retention and erasure.** FACT: the requirement states the policy is undecided and nothing exposes erasure; expired sessions are pruned at sign-in; receipts, billing events and rate-limit rows grow without a limit. JUDGMENT: honest and owned. It blocks outside users (N2).

**Secrets.** FACT: per-role secrets, parse errors never quote values, payload keys support a ring for rotation. No written list of secrets or how to change each. Changing `BETTER_AUTH_SECRET` signs everyone out. JUDGMENT: one short table in a runbook. Secret scanning on the hosted repository was not checked.

**Supply chain.** FACT: exact versions, frozen installs, `allowBuilds` list, pnpm 11 defaults [1 day minimum release age and blocked exotic sub-dependencies](https://pnpm.io/settings/dependency-resolution), `trustPolicy` off; base images by digest; workflows `contents: read`. All 23 action uses are tags (`@v4`), including third-party `pnpm/action-setup` and `azure/setup-helm`; [GitHub advises](https://docs.github.com/en/actions/reference/security/secure-use) full commit SHAs. No update bot. JUDGMENT: pin actions (one hour). `trustPolicy: no-downgrade` is worth a try. SBOM and provenance: not now.

**Errors, alerts, health.** FACT: Alertmanager is off and alerting is not required. Database failure metrics are `(not built)`. Health checks are sound: liveness has no remote dependency, readiness is bounded, optional services never fail it. JUDGMENT: alerts wait for users; D2 is the gap that matters now.

**Backups.** FACT: the release definition has WAL and base backups but `backup.enabled: false`; restore is required to be demonstrated and has not been; object storage has no backup. JUDGMENT: development data is disposable, so not now (N3).

**Clock and time zones.** FACT: the data rule requires `timestamptz` and names the Better Auth tables as the exception. JUDGMENT: owned; convert them in any later auth migration.

**Jobs without an owner.** FACT: story recovery is a Temporal schedule; billing repair is a CronJob (not run on a cluster, and not scheduled in development). Nothing else is periodic. No finding.

**Settings, parity, debt.** FACT: no `TODO`/`FIXME` and no skipped tests; 90 `test.todo` lines stand for unproven statements. PostgreSQL is 18.7 everywhere; Redis is 8.2.11 in development and CI and 8.2.1 in the old release installer (`infra/platform/redis/install.mjs:208`). The chart sets `OFFSCREEN_DEPLOYMENT=staging` for the Worker but no `WORKFLOW_BUNDLE_PATH`, which WRK-48 requires, unless its secret carries it. JUDGMENT: settle with the Worker image (same step as D3).

**Personal data in logs.** FACT: request records list fixed fields; Nest and error text are dropped. JUDGMENT: good; only D2's two raw-error prints.

## 4. Proposed rule text

| #   | Sentence                                                                                                                                             | File                                 | Held by                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------------- |
| R1  | **(B)** A response or unit of work with no natural end ends when the drain begins, and a test drains with one open.                                  | `stack-server.md`, NestJS            | Drain test per kind of stream             |
| R2  | **(B)** A process that opens database connections has a row in the connection budget (processes × pool, surge included) below `max_connections`.     | `stack-data.md`                      | Chart test sums the rows                  |
| R3  | **(B)** Every Workflow type has a recorded history replayed by a test; a change that fails it states how runs in flight are handled, in the issue.   | `stack-server.md`, Temporal          | Test refuses a Workflow without a history |
| R4  | **(B)** Every JSON answer is parsed by its route's schema in the route's HTTP test.                                                                  | `integration-testing.md`             | Shared HTTP test client parses by route   |
| R5  | **(B)** A route that changes state names, in its requirement, what a repeat of the same request does.                                                | `stack-server.md`, contracts         | Review                                    |
| R6  | **(B)** Server source writes no `console`; a package reports through a sink its host gives it. Entry points and startup refusals are the exception.  | `stack-server.md`, Observability     | ESLint `no-console`                       |
| R7  | **(B)** Every edge (server, pool, client, provider) states its time and size limit in the owning requirement's Bounds; "library default" is written. | `stack-server.md`, Async             | Review; bounds tested where they are ours |
| R8  | **(B)** Every action in a workflow is pinned to a full commit SHA with its version in a comment.                                                     | `git-lifecycle.md` or the CI's owner | Repository check over `.github/`          |

R1, R3, R6 and R8 are the ones a tool can refuse. Put R2 and R7 where the requirement-format study puts Bounds.

## 5. Proposed issues, by value

| Order | Issue                                                                                                    | Size                 |
| ----- | -------------------------------------------------------------------------------------------------------- | -------------------- |
| 1     | API drain ends event streams (D1, R1). Maintenance against API-65, test first                            | S                    |
| 2     | HEALTH-20 replay test (exists; add R3)                                                                   | S                    |
| 3     | Server diagnostics go through the host's logger (D2, R6). Changes several requirement sets               | M                    |
| 4     | HEALTH-18 advisories (exists)                                                                            | M                    |
| 5     | Pin actions to SHAs with a check (R8)                                                                    | S                    |
| 6     | HTTP tests parse every answer by its schema (R4)                                                         | S to M               |
| 7     | Worker release readiness: versioning choice, bundle path, WRK-20 wording, connection budget (D3, D5, R2) | M, with release work |

## 6. Not now

| #   | Item                                                                             | Trigger that changes it                               |
| --- | -------------------------------------------------------------------------------- | ----------------------------------------------------- |
| N1  | Breaking-change check on `openapi.json`; tolerant parsing or two-step field adds | First deployment used by someone other than the owner |
| N2  | Retention periods, erasure and export for participants                           | Before the first outside participant (owner decision) |
| N3  | Backups on, restore drill, object-storage backup                                 | First data that must not be lost                      |
| N4  | Alerts, error tracker, SLOs                                                      | First deployment that runs unattended                 |
| N5  | Slow-query and lock logging, `pg_stat_statements`                                | First release cluster run                             |
| N6  | Load shedding, per-request deadline, connection pooler, `transaction_timeout`    | A measured saturation, or a second API replica        |
| N7  | SBOM, signed provenance, update bot                                              | Publishing images, or advisories piling up again      |
| N8  | `trustPolicy`, secret list and rotation runbook                                  | Cheap; take with issue 5 if wanted                    |

## Not verified

- D1 was not run. One drain test settles it.
- Temporal's behaviour with no Current version: the linked page implies it and our development script's comment says it; the page does not say it outright. The TypeScript client's default call deadline.
- GitHub's repository settings (secret scanning, branch rules), and whether any advisory is reachable.
- Query plans, missing indexes and real pool waits (no database was started).
- Whether the Worker's secret carries `WORKFLOW_BUNDLE_PATH` (secret values were not read).
- Response fields were not compared route by route with their schemas.
- Also read: [Stripe webhooks](https://docs.stripe.com/webhooks) (our receipt follows it), [PostgreSQL timeouts](https://www.postgresql.org/docs/18/runtime-config-client.html), [node-postgres pool sizing](https://node-postgres.com/guides/pool-sizing), [Node security practices](https://nodejs.org/en/learn/getting-started/security-best-practices). OWASP API4 was seen only through a search summary.
