# Release definition

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Kubernetes desired state of the release environment, for any conforming cluster: upstream Helm charts and the application chart, composed by one Helmfile with one values file per environment. The local Kind cluster that runs it is a separate unit, [infra/kind](../kind/README.md).

**Not proven live.** The definition is maintained and checked by offline rendering only. Expect problems at the next run on a cluster, above all in what changed since the last one: the billing repair CronJob and the API's Stripe settings (WL-21 to WL-23), the database's network policy for the repair (PG-7), and the API's start without story settings (WL-20). By the owner's decision of 2026-12-24 no cluster is run for now: local development comes first ([release environment](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the definition guarantees (`KUB`) |
| `helmfile.yaml.gotmpl` | The releases, their order and which run in an environment |
| `environments/` | `defaults.yaml` and one values file per environment; only these differ between environments |
| `base/chart/` | The namespaces, each enforcing Pod Security `restricted` and denying ingress by default |
| `base/gateway-api-crds/` | The Gateway API standard-channel CRDs, for clusters that do not provide them |
| `platform/<service>/` | One backing service: its requirements, the values of its upstream chart and any local chart |
| `charts/storyhand/` | The application chart: Web, API, Worker and the migration Job |
| `vendor/` | The upstream charts, pinned, so rendering works offline |
| `tests/` | The specification tests of `KUB`, and the offline renderer and object shapes that every unit's tests share |

## Use

An environment is a values file in `environments/`. Image digests are passed per release:

```sh
cd infra/kubernetes
helmfile --environment <env> \
  --state-values-set images.web=sha256:<digest>,images.api=sha256:<digest> diff
helmfile --environment <env> --state-values-set ... apply
helmfile --environment <env> --selector name=postgres test
```

`apply` applies only what changed; repeating it changes nothing. Before the first `apply`, apply `--selector name=base` (the namespaces) and create the environment's Secrets: database roles `postgres-game-migrate` and `postgres-game-runtime` (`username`, `password`, and `uri` in the application namespace), and `storyhand-authn` (`BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`). Where `billing.enabled` is true, also `storyhand-billing` (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MEMBERSHIP_PRICE_ID`; [what they are](../../packages/commerce/billing/README.md)). With a Worker, also `storyhand-worker` (`WRITER_ROUTES`, `PAYLOAD_CODEC_KEYS` and `MODELS_API_KEY`, with `REDIS_URL` where there is a Redis; [what they are](../../apps/worker/README.md)) and `object-storage-worker` (`bucket`, `region`, `endpoint`, `forcePathStyle`, `accessKeyId`, `secretAccessKey`). With backups, also `postgres-backup-s3` in the database's namespace (`accessKeyId`, `secretAccessKey`). The Kind environment creates its Secrets, without these and billing's, with [`infra/kind/secrets.sh`](../kind/README.md).

## Known gaps

- After a failed migration, never repeat `apply` with the same digests: it passes over the failed release (KUB-31). Take the [way back](../../docs/runbooks/release/deploy.md#back-out).
- There is no smoke check after an apply (KUB-19) and no teardown command (KUB-21).
- No runner collects the KUB-29 acceptance journey yet. Its judge exists: `assessBrowserProof` in [`scripts/repo-tools/stack-browser-proof.mjs`](../../scripts/repo-tools/stack-browser-proof.mjs) refuses health-only evidence and names each missing step; the runner would drive the journeys in `apps/web/e2e` against the environment's route and hand it the result.
- Switching `gatewayApi.provided` to true removes the CRDs that the definition installed, and every route with them (KUB-8).
- Temporal, Redis, RabbitMQ, object storage and the telemetry collector are not part of the definition yet (`TMP`, `RDS`, `MQ`, `OS`, `OBR` are expected failures); setting one of them to `in-cluster` renders without it and without a word (KUB-5). So the Worker runs only against external Temporal and object storage, and PostgreSQL backups have no destination in the Kind environment.
- The superseded release source under [`infra/platform/`](../platform/), [`infra/clusters/`](../clusters/README.md), [`infra/environments/`](../environments/README.md) and [`infra/verification/`](../verification/README.md) is not retired yet ([INFRA-REQ-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/bd9e61fc0827f7ebf261e61a33d7f1cb8e3be902/work/open/component-requirements/infra-req-01-infrastructure-requirements/ISSUE.md)).

## Development

```sh
pnpm test:integration:root
```

Requires Helm and Helmfile; `diff` and `apply` also need the helm-diff plugin.
