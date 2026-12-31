# Release definition

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

The Kubernetes desired state of the release environment, for any conforming cluster: upstream Helm charts and the application chart, composed by one Helmfile with one values file per environment. The local Kind cluster that runs it is a separate unit, [infra/kind](../kind/README.md).

**Last run on a cluster: 2026-12-30, on Kind.** Seen to work: the installation on an empty cluster with one `apply`, a repeated `apply` that changes nothing, an update without a lost request, a failed migration and a missing Secret that leave the running version alone, going back to an older version whose database is four migrations ahead, and forward again, the return after the API, the database or the whole node was killed, the network rules, the job for expired sign-ins, the telemetry of Web and the API in the group outside, also after the cluster was deleted, Temporal, which kept its work when it and the database were replaced, and the [journey](#the-journey) with the model stand-in, on a cluster that was empty before one `apply`, after which the node used 3.8 GiB of memory. **Not run:** signing in through GitHub itself, billing and its repair with real settings, a paid model, forks, and backups.

## Source map

| Path | Holds |
| --- | --- |
| `REQUIREMENTS.md` | What the definition guarantees (`KUB`) |
| `helmfile.yaml.gotmpl` | The releases, their order and which run in an environment |
| `environments/` | `defaults.yaml` and one values file per environment; only these differ between environments |
| `base/chart/` | The namespaces, each enforcing Pod Security `restricted` and denying ingress by default |
| `base/gateway-api-crds/` | The Gateway API standard-channel CRDs, for clusters that do not provide them |
| `platform/<service>/` | One backing service: its requirements, the values of its upstream chart and any local chart |
| `charts/storyhand/` | The application chart: Web, API, Worker, the migration Job and the model stand-in |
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

`apply` applies only what changed; repeating it changes nothing. Before the first `apply`, apply `--selector name=base` (the namespaces) and create the environment's Secrets: database roles `postgres-game-migrate` and `postgres-game-runtime` (`username`, `password`, and `uri` in the application namespace), `postgres-temporal` where Temporal is in the cluster (`username` and `password`, in the namespaces of the database and of Temporal), `redis-users` in the namespace of Redis, where it is in the cluster (the passwords `api`, `worker` and `probe`), `rabbitmq-definitions-users` in the namespace of the broker, where it is in the cluster (`users.json`, a [definitions file](platform/rabbitmq/README.md#users) with the users `api`, `billing-worker` and `smoke`, and `smoke`, the password of the last), and `storyhand-authn` (`BETTER_AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`). Where there is a Redis, in the cluster or outside, also `redis-api` and, with a Worker, `redis-worker` (`uri`, each with its own user). Where `billing.enabled` is true, also `rabbitmq-api` and `rabbitmq-billing-worker` (`uri`, each with its own user) and `storyhand-billing` (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MEMBERSHIP_PRICE_ID`; [what they are](../../packages/commerce/billing/README.md)). With a Worker or the story routes (`starterContentDir`), also `storyhand-worker` (`WRITER_ROUTES`, `PAYLOAD_CODEC_KEYS` and `MODELS_API_KEY`; the API is given the first two; [what they are](../../apps/worker/README.md)) and, with a login for each program, `object-storage-worker` and `object-storage-api` (`bucket`, `region`, `endpoint`, `forcePathStyle`, `accessKeyId`, `secretAccessKey`; [what the store behind it has to do](platform/object-storage/REQUIREMENTS.md)). With backups, also `postgres-backup-s3` in the database's namespace (`accessKeyId`, `secretAccessKey`). The Kind environment creates its Secrets, the two of object storage and a `storyhand-worker` whose writer reaches no supplier among them, and without `postgres-backup-s3` and billing's, with [`infra/kind/secrets.sh`](../kind/README.md).

## The journey

It runs on the Kind release after `apply`, with the Secrets of [`secrets.sh`](../kind/README.md#use), whose writer route names the model stand-in, and the object store running:

```sh
node infra/kubernetes/tests/journey.ts
```

It makes sessions for two new people, has one of them begin a story, write on and read it back through `https://storyhand.localhost`, checks that the other is refused it, and stops Web, the API, the Worker, Temporal and the database once each, writing on after each ([KUB-29](REQUIREMENTS.md#checking-an-environment)). The [model stand-in](charts/storyhand/REQUIREMENTS.md#telling-stories) writes, so nothing costs money. It waits for the Worker to be current, and takes what a release cannot do yet as the operator, with `kubectl`: it makes the two sessions with the sign-in package's code, and gives the one who writes an allowance with Usage's code and the migration login.

It leaves behind the two people with their sessions, one allowance and the story.

## Known gaps

- There is no smoke check after an apply (KUB-19) and no teardown command (KUB-21).
- The [journey](#the-journey) is run by hand, does not fork, and does not sign in through GitHub itself (KUB-29). An older judge of it exists, and nothing feeds it: `assessBrowserProof` in [`scripts/repo-tools/stack-browser-proof.mjs`](../../scripts/repo-tools/stack-browser-proof.mjs) refuses health-only evidence and names each missing step, but expects 401 or 403 where the product answers 404.
- Switching `gatewayApi.provided` to true removes the CRDs that the definition installed, and every route with them (KUB-8).
- PostgreSQL backups have no destination in the Kind environment.
- The superseded release source under [`infra/platform/`](../platform/), [`infra/clusters/`](../clusters/README.md), [`infra/environments/`](../environments/README.md) and [`infra/verification/`](../verification/README.md) is not retired yet ([issue 176](https://github.com/DenisSkulovic/offscreen-rpg/issues/176)).

## Development

```sh
pnpm exec turbo run test:integration:infra
```

Requires Helm 4 and Helmfile; `diff` and `apply` also need the helm-diff plugin.
