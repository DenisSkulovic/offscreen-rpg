# Development environment requirements

Component requirements of the development environment (the root [`compose.yaml`](../../compose.yaml), the setup and launch commands behind `pnpm dev:*` and their support in this directory), ID prefix `DEV`. **Owns:** each checkout's backing services on Docker Compose and how the host applications are started against them. **Does not own:** independent checkouts, no mandatory services, the safe edit loop and the preserving lifecycle ([local environments](../../docs/system/engineering-environment.md#local-environments)); the lifecycle rule for all infrastructure ([infrastructure lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle)); separate migration and runtime identities ([secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials)); the observability group ([OBG](../platform/observability/dev/REQUIREMENTS.md)) and Phoenix ([OBP](../platform/observability/phoenix/REQUIREMENTS.md)); local account administration ([`@offscreen/admin`](../../packages/domain/admin/README.md)); what permits live spending, which is the account's allowance alone ([Usage](../../packages/commerce/usage/REQUIREMENTS.md#required-behavior)); setting up live model access for story writing ([story writing guide](../../docs/guides/story-play.md)); the release environment ([release definition](../kubernetes/REQUIREMENTS.md)). The source map and operating steps are in the [README](README.md).

## Purpose

Let a developer run the whole system from one checkout: the API, Web and Worker on the host with hot reload, beside that checkout's own backing services in Docker Compose ([deployment](../../docs/architecture/deployment.md#development)), with nothing shared with another checkout.

## Required behavior

**Services.**

- **DEV-1** One Compose definition describes every backing service. PostgreSQL starts by default; Redis, the Temporal dev server, object storage, the observability group and Phoenix each start only when their Compose profile is named. (not built)
- **DEV-2** Every service image is pinned by version and digest, and the major versions of PostgreSQL, Redis and Temporal equal those of the release definition ([environment parity](../../docs/system/compatibility-and-delivery.md#environment-parity)). (not built)
- **DEV-3** Every service has a health check, and the start command returns only when every requested service is healthy; if one is not healthy within its bound, the command fails and names it. (demonstration) (not built)
- **DEV-4** Every service runs under a memory limit.

**One checkout, one project.** Constrained by [independent checkouts](../../docs/system/engineering-environment.md#local-environments).

- **DEV-5** Each checkout is its own Compose project: its project name, host ports and secrets come from that checkout's environment files, so two checkouts run side by side with separate containers, networks and volumes.
- **DEV-6** Every published port binds to `127.0.0.1`.
- **DEV-7** Setup writes the checkout's environment files once, with distinct generated secrets mode `0600`; if a file exists, setup leaves it unchanged.
- **DEV-8** Every command names this checkout's project explicitly and acts on nothing else: it never stops, removes or prunes another project's containers, networks or volumes. (inspection)

**Database.**

- **DEV-9** When the database volume is empty, first start creates the application database with a migration role and a runtime role; the bootstrap credential reaches no application.
  The runtime role reads and writes rows and takes the next value of a sequence; it sets no sequence and creates nothing, temporary tables included.
- **DEV-10** The schema is applied only by the migrate command ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)). (inspection)

**Looking at the data.** For the developer and for coding agents, on this checkout's own database.

- **DEV-22** `pnpm dev:data query <statement>` runs one `psql` statement, SQL or a description such as `\d story`, and prints its result.
- **DEV-23** Every way of looking uses the login `game_viewer`, which can change nothing. It sees the structure of every table, and the rows of every table except `account`, `session` and `verification`, which hold live credentials. A statement of it ends after 30 seconds, and it holds at most six connections, so it cannot starve the applications.
- **DEV-24** `pnpm dev:data map [port]` draws the tables and their relations as they are in the running database, one map of all and one for each area, and serves them on `127.0.0.1` until it is stopped. An area's map also shows the tables it points to. A table that belongs to no area is in the map of all, and the command names it.
- **DEV-25** `pnpm dev:data connect` creates the login, or renews its rights and password, and prints what a database client needs: host, port, database, login and the file that holds the password, never the password itself. `query` and `map` create the login when it is absent.

**Object storage.**

- **DEV-11** Object storage uses one generated credential for this checkout, and the setup for story writing creates its bucket when it is absent and never deletes or empties one.

**Cache.**

- **DEV-15** The Redis application user may publish to the story change-notice channels `story:*:hint` and subscribe to them by name or by pattern ([change notices](../../packages/domain/story-play/REQUIREMENTS.md), SP-180; [pattern subscription](../../packages/foundation/cache/REQUIREMENTS.md), CA-24), and to no other channel.

**Applications.**

- **DEV-12** One command starts the API, Web and Worker on the host in watch mode against the services that are running. Each process receives only the settings and credentials its role needs (WL-9 to WL-11 apply alike): the API and Worker get the runtime database credential, never the migration or bootstrap one, and Web gets no backing-service credential.
- **DEV-28** The API's environment file may carry the three Stripe test-mode settings of [Billing](../../packages/commerce/billing/REQUIREMENTS.md) (BIL-1): all three lines or none, each allowed to be empty. They reach the API alone, except the key, which the event forwarder of DEV-29 gets as well. Billing refuses a partial or live set at startup, naming the setting (BIL-36, BIL-37, BIL-40); the launcher judges the values only to decide on the forwarder.
- **DEV-29** When the Stripe key of DEV-28 is a test key, `pnpm dev` also forwards the account's Stripe events to this checkout's API, through the Stripe CLI, and stops with the rest. The forwarder receives the Stripe key and no other secret, and no output of it shows the key or the webhook secret. When the CLI is not installed, the account does not answer, `STRIPE_WEBHOOK_SECRET` is not the one the CLI signs with, or the CLI ends by itself, one line says that events are not forwarded and why, and the applications run all the same. Without a test key nothing is started or said. Events sent while nothing forwards are not caught up by it.
- **DEV-30** The line `STORYTELLER_REVISION_CACHE` in `.env.play` is optional and reaches the API and the Worker alike, which read it ([API-86](../../apps/api/REQUIREMENTS.md), [WRK-66](../../apps/worker/REQUIREMENTS.md)).
- **DEV-13** The Web dev server reaches the API over TLS with a certificate generated once per checkout, which Web alone trusts ([development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation)).

**Live accounts and recovery.** Local operator commands, using the migrator login.

- **DEV-18** `pnpm dev:play provision-live <email> [usd]` creates the signed-up user's Usage account when it is absent; it never unfreezes spending. Given an amount in USD with at most six decimals, it sets the account's live lifetime allowance to that amount, replacing any earlier one; without one it leaves the live allowance as it is. It sets no platform limit, and no other command or approval is needed before the allowance can be spent.
- **DEV-20** `pnpm dev:admin setup <email>` run again for the same user applies the Admin grant file to the existing Admin login before checking it, so a new right needs no manual repair. When applying it fails, the message says that, and that the login's rights are as they were. The API's refusal of a login with other rights names that command.
- **DEV-21** `pnpm dev:play provision-scripted` gives every account its scripted allowance where it has none.

**Scripted writer.** The provider-free model transport of scripted stories ([SP-120](../../packages/domain/story-play/REQUIREMENTS.md#execution-modes)).

- **DEV-16** The scripted writer ignores the story prompt, the storyteller prompt and every other text of a request. It reads only the request's structure (opening or continuation, whether tool results are present, the tools offered), varies by a count of its calls and never at random, and refuses a request that does not offer `submit`. Where a call log is configured the count is the log's; otherwise it starts at the process's start time in whole seconds, so a restarted Worker does not write the earlier process's text again. Its reply states token counts and a cost; with `OFFSCREEN_E2E_MODEL_NO_COST` set it states the counts and no cost, as a supplier may.
- **DEV-17** At an opening the scripted writer first writes two short documents to its workspace, then submits a titled passage of several lorem ipsum paragraphs in Markdown, two to five options and both documents, keeping at least one at hand. At each continuation it first revises one of those documents, then submits a different passage with options and that document.

**Lifecycle.**

- **DEV-14** Stopping keeps every volume; deleting a checkout's data is a separate reset command that names the project and asks for confirmation. (demonstration)
- **DEV-26** `pnpm dev:up` starts everything `pnpm dev` needs: PostgreSQL and each of Redis, Temporal and object storage that is set up in this checkout. `pnpm dev:up:grafana` starts the observability group as well. A service that is already running stays as it is; one that does not start is named, with its reason, and the others start all the same. The refusal of `pnpm dev` for a service that is not running names `pnpm dev:up`.
- **DEV-27** `pnpm dev:stop` stops every backing service of this checkout, and `pnpm dev:status` prints one line for each: up, not healthy, stopped, not set up or unknown.

## Not required

- Application containers or Kubernetes for daily development.
- Verifying the Docker engine's or bind mounts' identity beyond Compose's own project labels: the developer's workstation is trusted ([development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation)).
- Production durability, authentication or topology for the Temporal dev server and the local object store.
- A workstation other than Linux, natively or under WSL ([engineering environment](../../docs/system/engineering-environment.md#not-required)).
