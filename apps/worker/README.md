# @offscreen/worker

`apps/worker` is the generic composition root for background processing. It owns no business work: `WORKER_ROLE` selects one role, the role builds that package's clients and registers its Workflows and Activities. Boundary laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md).

The one role is `story-play`. No funding provider is wired, so admissions made by this process are refused.

Variables are defined in [`src/config/env.schema.ts`](src/config/env.schema.ts) (database variables in `@offscreen/db`; object storage credentials follow the AWS SDK default chain). A refusal names variables, never values. `MODELS_TRANSPORT` has no default; `scripted` requires `OFFSCREEN_DEPLOYMENT=development-poc` and a `MODELS_SCRIPT_MODULE` that exports `script`. Staging and production require a prebuilt `WORKFLOW_BUNDLE_PATH`, built with the `failureConverterPath` of `@offscreen/temporal-payloads`.

`REDIS_URL` publishes content-free story hints; unset, none are published. `PREVIEW_REDIS_URL` publishes development text previews and is unset by default: it is accepted only under `development-poc`, with an ACL user other than the one in `REDIS_URL`, and is to be set only once that user's isolation is proven. Previews also need a designated story and an inspector listed in `DEV_INSPECTORS`.

Health listens on `HEALTH_HOST:HEALTH_PORT`: `/livez`, `/startupz`, `/readyz`.

```bash
pnpm --filter @offscreen/worker typecheck
pnpm exec turbo run test --filter=@offscreen/worker   # builds, then runs the offline refusal tests
```

No Worker image or Deployment exists.
