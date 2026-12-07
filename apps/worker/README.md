# @offscreen/worker

`apps/worker` is the generic composition root for background processing. It owns no business work: one compiled workload role per process. Story Play on Temporal is the sole compiled workload. Boundary laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

## Source layout

- **`src/main.ts`** — generic process entry and explicit role selection. `WORKER_ROLE=story-play` is the only valid role. Unknown roles are refused by the configuration parser before any connection.
- **`src/roles/story-play.ts`** — Story Play workload composition (database, Redis, object storage, models transport, Temporal Client, codec, activities, reconciliation schedule, funding policy, preview and hint publishing, cleanup).
- **`src/transports/temporal.ts`** — native Temporal Worker hosting (connection, `Worker.create`, versioning, slots, bundle vs workflows path, health projection, `run`, cleanup).
- **`src/config/`** — validated configuration for this compiled workload (`env.schema.ts`).
- **`src/health.ts`** — `/livez`, `/startupz`, `/readyz`.

The one role is `story-play`. No real funding provider is wired, so admissions made by this process are refused unless test-only synthetic funding is explicitly enabled. `readWorkerConfig` calls `readSyntheticFunding`: `STORY_SYNTHETIC_FUNDING=enabled` with `STORY_SYNTHETIC_FUNDING_ACCOUNTS`, and only when `OFFSCREEN_DEPLOYMENT=development-poc` and `MODELS_TRANSPORT=scripted`.

Variables are defined in [`src/config/env.schema.ts`](src/config/env.schema.ts) (database variables in `@offscreen/db`; object storage credentials follow the AWS SDK default chain). A refusal names variables, never values. `MODELS_TRANSPORT` has no default; `scripted` requires `OFFSCREEN_DEPLOYMENT=development-poc` and a `MODELS_SCRIPT_MODULE` that exports `script`. Staging and production require a prebuilt `WORKFLOW_BUNDLE_PATH`, built with the `failureConverterPath` of `@offscreen/temporal-payloads`. The bundle is not built by this app; `createDataConverter` supplies the `dataConverter` (including failure converter path metadata) passed to `Worker.create`.

`REDIS_URL` publishes content-free story hints; unset, none are published. `PREVIEW_REDIS_URL` publishes development text previews and is unset by default: it is accepted only under `development-poc`, with an ACL user other than the one in `REDIS_URL`, and is to be set only once that user's isolation is proven. Previews also need a designated story and an inspector listed in `DEV_INSPECTORS`.

Health listens on `HEALTH_HOST:HEALTH_PORT`: `/livez`, `/startupz`, `/readyz`.

```bash
pnpm --filter @offscreen/worker typecheck
pnpm exec turbo run test --filter=@offscreen/worker   # builds, then runs the offline refusal tests
```

No Worker image or Deployment exists.