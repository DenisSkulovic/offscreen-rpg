# infra/development requirements

- **ID prefix:** `DEV`
- **Kind:** infrastructure unit
- **Owns:** the services that a developer's computer runs for one checkout (the root `compose*.yaml` files), the commands behind `pnpm dev` and `pnpm dev:*`, how the applications are started against those services, and the writer of scripted stories.
- **Does not own:** the logs, traces and metrics of a checkout ([development Grafana group](../platform/observability/dev/REQUIREMENTS.md)) and [Phoenix](../platform/observability/phoenix/REQUIREMENTS.md), what an operator may do ([Admin](../../packages/domain/admin/REQUIREMENTS.md)), what permits spending ([Usage](../../packages/commerce/usage/REQUIREMENTS.md)), and the release ([release definition](../kubernetes/REQUIREMENTS.md)).

## Purpose

This unit lets a developer run all of Storyhand on one computer: the API, Web and the Worker as ordinary programs, beside the database and the other services in Docker Compose ([deployment](../../docs/architecture/deployment.md#development)).
A checkout is one copy of the repository on that computer.
Consumers: the developer, coding agents, the [development Grafana group](../platform/observability/dev/REQUIREMENTS.md) and [Phoenix](../platform/observability/phoenix/REQUIREMENTS.md) (through the launcher), and the end-to-end tests of [Web](../../apps/web/REQUIREMENTS.md) (the scripted writer and the allowance).

## Promises

- **DEV-P1** **One command starts what is needed.** After a restart of the computer, one command starts the database and every other service that was set up, and another starts the applications. What does not start is named, with the reason, and the rest starts all the same. One gap is left: after a pull has replaced a file that a service reads, the commands can refuse that service.
  For: [local environments](../../docs/system/engineering-environment.md#local-environments), [operable by a person](../../docs/system/observability-and-operability.md#operator-control), [run Storyhand locally](../../docs/guides/fresh-clone-bootstrap.md#day-to-day).
- **DEV-P2** **Nothing is lost by itself.** Stories, accounts and settings survive a stop, a restart and a repeated setup, and only an explicit command changes the structure of the data. A command that empties a checkout on purpose is not built yet.
  For: [explicit, preserving lifecycle](../../docs/system/engineering-environment.md#local-environments), [data survives everything but teardown](../../docs/system/observability-and-operability.md#infrastructure-lifecycle).
- **DEV-P3** **Two checkouts never touch each other.** Each has its own services, data, passwords and sign-in, and a command works on its own checkout only. No other computer can reach any of it.
  For: [independent checkouts](../../docs/system/engineering-environment.md#local-environments), [distinct cookie names](../../docs/system/security-boundaries.md#development-and-release-separation), [bound to an explicit target](../../docs/system/observability-and-operability.md#infrastructure-lifecycle).
- **DEV-P4** **The computer keeps room for other work.** Only what was set up runs, and no service can take more than its share of memory. That a start is refused when too little memory or disk is left is not built yet.
  For: [local environments keep the workstation's headroom](../../docs/system/performance-and-capacity.md#admission-and-bounds), [no mandatory always-on services](../../docs/system/engineering-environment.md#local-environments).
- **DEV-P5** **Each program gets its own secrets, and nothing is open by accident.** A program receives only the passwords and keys that its work needs, and none of the commands here prints one. The inside of a story can be looked into only after the developer has written so into the settings. One right is still too wide: the key to the stored files also allows managing the store.
  For: [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials), [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).
- **DEV-P6** **A change to the code is seen at once.** While the applications run, an edit reaches them without a restart by hand. A mistake in the code leaves the last good version running, and an edit never cuts off a story that is being written.
  For: [a safe edit loop](../../docs/system/engineering-environment.md#local-environments).
- **DEV-P7** **Anybody may look at the data, and nobody can break it that way.** A developer who knows no SQL sees a map of the tables or browses them, and a coding agent asks one question at a time. Looking changes nothing, does not slow the applications down for long, and hides what would let somebody sign in as another person.
  For: [see the database](../../docs/guides/database.md), [what is true now](../../.agents/rules/runtime-evidence.md#which-source-answers-which-question), [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).
- **DEV-P8** **A story can be played without a model and without money.** A scripted writer answers in the model's place, always in the same way, whatever was written to it. All else on the way is the real thing.
  For: [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-120, SP-121), [automated checks are provider-free](../../docs/system/engineering-environment.md#invariants), [write stories locally](../../docs/guides/story-play.md#scripted-story-writing).
- **DEV-P9** **Real money is spent only up to the amount the developer names.** One command gives an account that amount. It never lifts a freeze.
  For: [live writing](../../docs/guides/story-play.md#live-story-writing-optional), [Usage](../../packages/commerce/usage/REQUIREMENTS.md).
- **DEV-P10** **Paying for a membership can be tried with test money.** What happens at the payment service reaches the developer's own copy. When it cannot, one line says why, and everything else runs.
  For: [test mode](../../docs/product/policies/membership-and-payments.md#test-mode), [Billing](../../packages/commerce/billing/REQUIREMENTS.md) (BIL-1, BIL-37).
- **DEV-P11** **What works here is not refused in the release.** The applications have the same rights in the database and the cache as they are to have in the release. That every service is a fixed copy, and of the same generation as the release's, is not built yet.
  For: [environment parity](../../docs/system/compatibility-and-delivery.md#environment-parity), [separate identities](../../docs/system/security-boundaries.md#secrets-and-credentials), [the release's database](../kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior) (PG-2, PG-17), [the release's cache](../kubernetes/platform/redis/REQUIREMENTS.md#required-behavior) (RDS-1, RDS-7).
- **DEV-P12** **An update never locks the developer out of local Admin.** The command that turned it on for an account also brings its rights up to date.
  For: [Admin](../../packages/domain/admin/REQUIREMENTS.md) (AD-4, AD-P10), [the API](../../apps/api/REQUIREMENTS.md) (API-67), [use local Admin](../../docs/guides/local-admin.md).

## Interface

### Offers

| Name                                                                                                    | Kind      | Statements                                                                                                          |
| ------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev:setup`                                                                                        | command   | DEV-5, DEV-7, DEV-13, DEV-34, DEV-36                                                                                |
| `pnpm dev:up`, `pnpm dev:up:grafana`, `pnpm dev:stop`, `pnpm dev:status`                                | command   | DEV-3, DEV-14, DEV-26, DEV-27, DEV-32, DEV-41, DEV-49                                                               |
| `pnpm dev:db`, `pnpm dev:migrate`                                                                       | command   | DEV-3, DEV-9, DEV-10, DEV-37                                                                                        |
| `pnpm dev:service <redis, temporal or objects> <setup, up, ps, logs, stop or restart>`                  | command   | DEV-3, DEV-7, DEV-8, DEV-14                                                                                         |
| `pnpm dev:service <observability or phoenix> …`                                                         | command   | [OBG-18](../platform/observability/dev/REQUIREMENTS.md), [OBP-6](../platform/observability/phoenix/REQUIREMENTS.md) |
| `pnpm dev`                                                                                              | command   | DEV-12, DEV-29, DEV-42 to DEV-45                                                                                    |
| `pnpm dev:data query`, `map`, `connect`                                                                 | command   | DEV-22 to DEV-25, DEV-38, DEV-39                                                                                    |
| `pnpm dev:play prepare`, `provision-scripted`, `provision-live`                                         | command   | DEV-11, DEV-18, DEV-21, DEV-46                                                                                      |
| `pnpm dev:admin setup`, `disable`                                                                       | command   | DEV-20, DEV-42                                                                                                      |
| `script`, in `./scripted-model`                                                                         | function  | DEV-16, DEV-17, DEV-47, DEV-48                                                                                      |
| `generation`, in `./scripted-model`                                                                     | function  | The record of a scripted reply that [WRK-50](../../apps/worker/REQUIREMENTS.md) reads                               |
| `./usage-operator`: the functions behind the two `provision` commands, and one for the end-to-end tests | functions | DEV-18, DEV-21, DEV-46                                                                                              |

### Errors

Every refusal is one line that begins with `dev:`, and ends the command with a status other than zero.

| Error                                                          | Means                                                         | What changed                       | Statements            |
| -------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------- | --------------------- |
| `… already exists; setup never overwrites …`                   | This checkout, or this service of it, was set up before       | Nothing                            | DEV-7                 |
| `configuration for '<role>' is missing or invalid`             | A settings file is not in order                               | Nothing                            | DEV-35, DEV-28        |
| `… is not running healthy; run: pnpm dev:up`                   | A service that the command needs is not there                 | Nothing                            | DEV-12                |
| `… resource is not owned by this checkout`                     | A container, volume or network of that name is not recognized | Nothing                            | DEV-8, DEV-41         |
| `<service> failed`, with the end of its own message            | That service did not start or stop                            | The others were started or stopped | DEV-3, DEV-26, DEV-27 |
| `Stripe events are not forwarded: <why>`                       | Payments cannot be tried; `pnpm dev` itself goes on           | Nothing                            | DEV-52                |
| `provision-live` names what is wrong with the e-mail or amount | Nobody signed up with it, or it is no amount in USD           | Nothing                            | DEV-18                |

### Configuration

The files are listed in the [README](README.md#local-files-ignored-by-git-never-committed); setup writes them, and the lines below are what a person adds.

| Setting                                                                                  | Required         | Checked by                 | Statements     |
| ---------------------------------------------------------------------------------------- | ---------------- | -------------------------- | -------------- |
| The Docker context and the ports that are given to `setup`                               | Yes              | `setup`                    | DEV-5, DEV-7   |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` in `.env.api`                                 | To sign in       | The API                    | DEV-42         |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MEMBERSHIP_PRICE_ID` in `.env.api` | No               | The launcher, then Billing | DEV-28, DEV-29 |
| `DEV_INSPECTORS` in `.env.api`, `OFFSCREEN_DEV_WORKBENCH` in `.env.web`                  | No               | The launcher               | DEV-45         |
| `STORYTELLER_REVISION_CACHE` in `.env.play`                                              | No               | The API and the Worker     | DEV-30         |
| `.env.play.route.json`, `MODELS_API_KEY` in `.env.play.provider`                         | For a live model | The launcher               | DEV-35, DEV-42 |
| `OFFSCREEN_E2E_MODEL_LOG`, `OFFSCREEN_E2E_MODEL_NO_COST`, read by the scripted writer    | No               | Nobody                     | DEV-47, DEV-48 |

## Required behavior

### Services

Of the Grafana group and Phoenix, their own sets say when they are ready (OBG-20, OBP-8).

- **DEV-1** One Compose definition describes every service, and each one but the database starts only when its profile is named. (not built) (no reason found)
- **DEV-31** Only the database belongs to every checkout: each other service runs only after somebody has set it up. (for DEV-P4)
- **DEV-2** The image of every service is pinned by its version and its digest. (not built)
  Without it, the same name could bring another program tomorrow, here and not in the release. (for DEV-P11)
- **DEV-33** The major versions of PostgreSQL, Redis and Temporal equal those of the release definition. (not built) (for DEV-P11)
- **DEV-3** Every service has a health check, and the command that starts it returns only when it is healthy.
  If it does not become healthy within the bound of its check, the command fails and names it.
  Without it, the applications could start before the database answers. (for DEV-P1)
- **DEV-4** Every service runs under a memory limit. (for DEV-P4)
- **DEV-32** If the computer has too little free memory or disk for the services to be started, or this cannot be read, the command refuses before it starts one. (not built) (for DEV-P4)
- **DEV-41** After a file that a service reads has been replaced, as by a pull, every command still takes the service for this checkout's own. (not built)
  Without it, starting, stopping and `pnpm dev` are all refused until somebody removes the container by hand. (for DEV-P1)

### One checkout, one project

- **DEV-5** Each checkout is a Compose project of its own: its name, ports and secrets come from that checkout's files, so that two run side by side with separate containers, networks and volumes. (for DEV-P3)
- **DEV-36** The names of the sign-in cookies hold the name of the checkout's project.
  Without it, signing in to one checkout would sign the developer out of another, since a browser does not tell ports apart. (for DEV-P3)
- **DEV-6** Every published port binds to `127.0.0.1`. (for DEV-P3)
- **DEV-7** Setup writes the files of a checkout, or of a service, once.
  If one of them exists, it refuses and leaves everything as it is.
  Without it, a repeated setup would replace the password of a database that keeps the old one. (for DEV-P2)
- **DEV-34** The secrets that setup makes are random, differ from each other and stand in files that only their owner can read. (for DEV-P5)
- **DEV-35** If a settings file belongs to another checkout, can be read by others, is a link, or holds a line that it may not hold, whatever needs it is refused, and no value from it is printed. (for DEV-P3, DEV-P5)
- **DEV-8** Every command names this checkout's project and acts on nothing else: it never stops, removes or prunes containers, networks or volumes of another. (inspection) (for DEV-P3)

### Database

- **DEV-9** When the database is empty, its first start creates two logins, one for changing the structure and one for the running applications. (for DEV-P5, DEV-P11)
- **DEV-37** The login of the running applications reads and writes rows and takes the next value of a sequence; it sets no sequence and creates nothing, temporary tables included.
  Without it, a statement could work here that the release refuses. (for DEV-P11)
- **DEV-10** Only `pnpm dev:migrate` changes the structure of the database ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)). (inspection)
  Without it, starting an unfinished branch could change the data for good. (for DEV-P2)

### Looking at the data

- **DEV-22** `pnpm dev:data query <statement>` runs one `psql` statement, SQL or a description such as `\d story`, on this checkout's database and prints its result. (for DEV-P7)
- **DEV-23** Every way of looking uses the login `game_viewer`, which can change nothing. (for DEV-P7)
- **DEV-38** `game_viewer` sees the structure of every table, and the rows of every table except `account`, `session` and `verification`, which hold live credentials. (for DEV-P5, DEV-P7)
- **DEV-39** A statement of `game_viewer` ends after 30 seconds, and the login holds at most six connections.
  Without it, a large question could take the database away from the applications. (for DEV-P7)
- **DEV-24** `pnpm dev:data map [port]` draws the tables of the running database and their relations, one map of all and one for each area with the tables it points to, and serves them on `127.0.0.1` until stopped.
  A table that belongs to no area is in the map of all, and the command names it. (for DEV-P7)
- **DEV-25** `pnpm dev:data connect` renews the login and prints what a database client needs: host, port, database, login, and the file that holds the password, never the password.
  `query` and `map` create the login where it is absent. (for DEV-P5, DEV-P7)

### Object storage and cache

- **DEV-11** `pnpm dev:play prepare` creates the bucket of this checkout when it is absent, and never empties or deletes one.
  Without the bucket, no story could be written. (for DEV-P1, DEV-P2)
- **DEV-40** The generated key with which the applications reach object storage opens this checkout's bucket alone and allows no management of the store. (not built) (for DEV-P5)
- **DEV-15** The Redis login of the applications may do what they need and nothing else: run the commands that they use, publish to the story change-notice channels `story:*:hint`, and subscribe to these by name or by pattern (SP-180, CA-24).
  Without it, a command or a channel that the release refuses would be noticed only there. (for DEV-P11)

### Applications

- **DEV-12** `pnpm dev` starts the API and Web, and the Worker where story writing is set up, against this checkout's running services.
  If one that they need does not run, it starts nothing and names `pnpm dev:up`. (for DEV-P1)
- **DEV-42** Each process gets only what its role needs.
  Web gets the credential of no service.
  The API and the Worker get the database login of running applications and no more powerful one, except that the API gets that of local Admin while it is on.
  The key of a live model reaches the Worker alone. (for DEV-P5)
- **DEV-13** Web reaches the API over TLS with a certificate that is made once for each checkout and that Web alone trusts.
  Without it, another program on that port could be handed somebody's sign-in. (for DEV-P5)
- **DEV-43** While `pnpm dev` runs, an edit reaches the API and Web by itself, and never restarts the Worker, which may be writing a story. (demonstration) (for DEV-P6)
- **DEV-44** An edit that does not compile leaves the version that runs as it is. (demonstration) (for DEV-P6)
- **DEV-45** Inspecting stories is off until `DEV_INSPECTORS` and `OFFSCREEN_DEV_WORKBENCH` stand in the checkout's own files; the same names in the caller's shell change nothing. (for DEV-P5)
- **DEV-30** The line `STORYTELLER_REVISION_CACHE` in `.env.play` is optional and reaches the API and the Worker alike, which read it (API-86, WRK-66). (no reason found)

### Paying with test money

- **DEV-28** `.env.api` may hold the three Stripe settings of BIL-1: all three lines or none, each allowed to be empty.
  They reach the API alone, except the key, which the forwarder of DEV-29 gets as well. (for DEV-P5, DEV-P10)
- **DEV-29** When the Stripe key is a test key, `pnpm dev` also forwards the account's Stripe events to this checkout's API, through the Stripe CLI, and stops this with the rest.
  Without a test key, nothing of it is started or said. (for DEV-P10)
- **DEV-51** The forwarder gets the Stripe key and no other secret, and nothing that it prints shows the key or the webhook secret. (for DEV-P5)
- **DEV-52** If the CLI is not installed, the account does not answer, `STRIPE_WEBHOOK_SECRET` is not the one that the CLI signs with, or the CLI ends by itself, one line says that events are not forwarded and why, and the applications run all the same. (for DEV-P10)

### Accounts and allowances

These commands use the login that may change the structure, which on a developer's computer may also set allowances ([AD-P10](../../packages/domain/admin/REQUIREMENTS.md#promises)).

- **DEV-18** `pnpm dev:play provision-live <email> [usd]` sets the live lifetime allowance of that person's account to the amount, in USD with at most six decimals, in place of any earlier one; without an amount it leaves it as it is.
  The allowance can then be spent: no other command or approval is asked for. (for DEV-P9)
- **DEV-46** `provision-live` creates the account of a person who has signed up when it is absent, sets no limit for the platform and never unfreezes spending. (for DEV-P9)
- **DEV-21** `pnpm dev:play provision-scripted` sets the scripted limits of the platform and the scripted allowance of every account, each only where there is none, and touches no live limit. (for DEV-P8)
- **DEV-20** `pnpm dev:admin setup <email>`, run again for the same person, gives the existing Admin login the rights of the grant file before it checks them.
  If that fails, the message says so, and that the rights are as they were.
  The API's refusal of a login with other rights names this command. (for DEV-P12)

### The scripted writer

- **DEV-16** The scripted writer reads only the structure of a request: opening or continuation, whether tool results are present, and the tools offered.
  The prompts and every other text change nothing.
  It refuses a request that does not offer `submit`. (for DEV-P8)
- **DEV-47** Its texts vary by a count of its calls and never at random.
  Where a call log is configured, the count is the log's; otherwise it starts at the second in which the process started.
  Without it, a restarted Worker would write the text of the earlier one again. (for DEV-P8)
- **DEV-17** At an opening it writes two short documents, then submits a titled passage of several lorem ipsum paragraphs in Markdown, two to five options and both documents, one of them at hand.
  At a continuation it revises one of them, then submits another passage with options and that document. (for DEV-P8)
- **DEV-48** Its reply states token counts and a cost; with `OFFSCREEN_E2E_MODEL_NO_COST` set, it states the counts and no cost, as a supplier may.
  Without it, charging for a story could be tried only with real money. (for DEV-P8)

### Starting, stopping and starting afresh

- **DEV-26** `pnpm dev:up` starts the database and each of Redis, Temporal and object storage that is set up; `pnpm dev:up:grafana` starts the Grafana group as well.
  One that runs by an unchanged definition stays as it is.
  One that does not start is named, with its reason, and the others start all the same. (for DEV-P1)
- **DEV-27** `pnpm dev:stop` stops every service of this checkout, the Grafana group and Phoenix included; one that does not stop is named, and the others stop all the same. (for DEV-P4)
- **DEV-49** `pnpm dev:status` prints one line for each service: up, not healthy, stopped, not set up or unknown. (for DEV-P1)
- **DEV-14** Stopping keeps every volume. (for DEV-P2)
- **DEV-50** Deleting the data of a checkout is a command of its own, which names the project and asks for confirmation. (not built)
  Without it, a person deletes volumes by hand and can take those of another checkout. (for DEV-P2, DEV-P3)

## Services

None: the unit is Compose definitions, a launcher and short commands that a person runs, with no server-side logic of its own.

## Files

None: the unit has no `src/`; its [README](README.md#files) says what each file is for.

## Owned data

`<project>` is the name of the checkout's Compose project.

| Data                                                                | Kept until                                    | Erased by                                      | Statements                    |
| ------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------- | ----------------------------- |
| Volume `<project>_pgdata`: the database                             | Somebody deletes it                           | The developer, by hand; a command is not built | DEV-9, DEV-14, DEV-50         |
| Volume `<project>_objects-data`: the stored files                   | Somebody deletes it                           | The developer, by hand; a command is not built | DEV-11, DEV-14, DEV-50        |
| Volume `<project>_temporal-data`: the histories of background work  | Temporal's retention passes, or it is deleted | Temporal; the volume by hand                   | DEV-14, DEV-50                |
| Redis: change notices and counts, in memory                         | Redis stops or needs the room                 | Redis                                          | DEV-15                        |
| `.env.*` and `.offscreen-dev-runtime/`: settings, keys, certificate | Somebody deletes them                         | The developer, by hand                         | DEV-7, DEV-13, DEV-34, DEV-35 |

## Invariants

None: what holds in every execution is said with each command above, and the integrity of the data is the matter of the packages that write it.

## Bounds

| Policy value                    | Value                                                       | Serves |
| ------------------------------- | ----------------------------------------------------------- | ------ |
| Memory of a service             | `deploy.resources.limits` in the root `compose*.yaml` files | DEV-4  |
| How long a start waits          | `healthcheck` in the same files                             | DEV-3  |
| Scripted limits of play         | `SCRIPTED` in [`usage-operator.ts`](usage-operator.ts)      | DEV-21 |
| What a start needs to be let in | None yet                                                    | DEV-32 |

## Best effort

- **DEV-53** Events of Stripe that arrive while nothing forwards them are not caught up by the forwarder. (inspection) (for DEV-P10)

## Concerns

| Concern                   | Answer                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Authorization             | DEV-6, DEV-23, DEV-37, DEV-42; whoever uses this computer as the developer may run every command.                     |
| Untrusted input           | DEV-18, DEV-35                                                                                                        |
| Secrets and personal data | DEV-25, DEV-34, DEV-38, DEV-40, DEV-42, DEV-51; the stories here are the developer's own, never a participant's.      |
| Concurrent calls          | DEV-5, DEV-7; two starts of one service meet in Docker Compose.                                                       |
| Repetition and retry      | DEV-7, DEV-18, DEV-20, DEV-21, DEV-26                                                                                 |
| A dependency fails        | DEV-3, DEV-12, DEV-26, DEV-52                                                                                         |
| Atomicity                 | DEV-7: a setup that breaks off in the middle leaves files behind, and the next one refuses until a person has looked. |
| Retention and erasure     | DEV-14, DEV-50                                                                                                        |
| Telemetry                 | None: the commands print to the person who runs them; the applications report to the Grafana group.                   |
| Paid or external calls    | DEV-18, DEV-29, DEV-42; `pnpm dev:data map` fetches two programs from the internet.                                   |

## Not required

- Containers for the applications, or Kubernetes, in daily development ([no mandatory always-on services](../../docs/system/engineering-environment.md#local-environments)).
- Checking Docker or its mounts beyond the project labels of Compose: the developer's computer is trusted ([development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation)).
- Durability, backups, sign-in or the layout of the release for the Temporal and object storage of a developer.
- The services of the automated tests: `scripts/test-services.sh` starts a set of its own, and no test falls back on those of a checkout ([owned, disposable targets](../../docs/system/engineering-environment.md#verification)).
- A record of who looked at the data here: production data never comes to a developer's computer, except as a sanitized copy ([development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation)).
- Judging the Stripe settings: Billing refuses a partial or a live set at the start and names the setting ([Billing](../../packages/commerce/billing/REQUIREMENTS.md), BIL-36, BIL-37, BIL-40).
- A computer without Linux, natively or under WSL ([engineering environment](../../docs/system/engineering-environment.md#not-required)).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** a pull that replaces `postgres-init.sh` or `redis.conf` can make every command refuse the running service, because the launcher compares the file with the one Docker once mounted. The person then removes the container by hand. This check is not required at all, and leaving it out is the simplest cure. Decides: the tech lead. Waits: DEV-P1, DEV-41.
- **Defect:** no command deletes the data of a checkout. The volumes of a removed worktree stay on the disk, and no command finds them again, because the project's name comes from the folder that is gone. Decides: the tech lead, how. Waits: DEV-P2, DEV-50.
- **Defect:** nothing looks at free memory or disk before services start, though the [system](../../docs/system/performance-and-capacity.md#admission-and-bounds) asks for it. Decides: the tech lead, how and at which amounts. Waits: DEV-P4, DEV-32.
- **Defect:** the key to object storage that the API and the Worker hold may read and write every bucket and manage the store, against [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials). Decides: the tech lead, how. Waits: DEV-P5, DEV-40.
- **Defect:** the images of PostgreSQL and of object storage, and those of the Grafana group and Phoenix, lack either the digest or the version. Decides: the tech lead. Waits: DEV-P11, DEV-2.
- **Defect:** `pnpm dev:data map` fetches its drawing program outside the lockfile. Its own version is exact, those of its many parts are not, against [third-party code](../../docs/system/security-boundaries.md#third-party-code). Decides: the tech lead, how. Waits: DEV-24.
- **Defect:** `provision-live` reads the table of users itself: [authn](../../packages/platform/authn/REQUIREMENTS.md#open-questions), AN-36.

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** who needs one Compose definition with profiles? There is one file for each service, the commands start only what was set up (DEV-31), and nothing was found that goes wrong. Recommended: give DEV-1 up. Decides: the tech lead. Waits: DEV-1.
- **Needs clarification:** who turns the memory of built-in Storytellers off on a developer's computer (DEV-30)? No page says what for. Recommended: keep it as long as the API and the Worker have the switch, so that it can be tried somewhere. Decides: the tech lead. Waits: DEV-30.
- **Needs clarification:** what stops the services from filling the disk? Their own output has no limit, unlike that of the Grafana group, and neither have the volumes. Recommended: the limit on output that the group has. Decides: the tech lead. Waits: DEV-P4.
- DEV-33 can be tested once the release has its Redis and Temporal ([RDS-1](../kubernetes/platform/redis/REQUIREMENTS.md#required-behavior), [TMP-1](../kubernetes/platform/temporal/REQUIREMENTS.md#required-behavior)); for PostgreSQL, [PG-2](../kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior) compares them already.
