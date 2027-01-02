# infra/development requirements

- **ID prefix:** `DEV`
- **Kind:** infrastructure unit
- **Owns:** the services that a developer's computer runs for one checkout (the root `compose*.yaml` files), the commands behind `pnpm dev` and `pnpm dev:*`, how the applications are started against those services, starting and stopping the Grafana group and Phoenix with their secrets and data, and the writer of scripted stories.
- **Does not own:** what the [development Grafana group](../platform/observability/dev/REQUIREMENTS.md) and [Phoenix](../platform/observability/phoenix/REQUIREMENTS.md) let in, keep and show, what an operator may do ([Admin](../../packages/domain/admin/REQUIREMENTS.md)), what permits spending ([Usage](../../packages/commerce/usage/REQUIREMENTS.md)), and the release ([release definition](../kubernetes/REQUIREMENTS.md)).

## Purpose

This unit lets a developer run all of Storyhand on one computer: the API, Web and the Worker as ordinary programs, beside the database and the other services in Docker Compose ([deployment](../../docs/architecture/deployment.md#development)).
A checkout is one copy of the repository on that computer.
Consumers: the developer, coding agents, the [development Grafana group](../platform/observability/dev/REQUIREMENTS.md) and [Phoenix](../platform/observability/phoenix/REQUIREMENTS.md) (through the launcher), and the end-to-end tests of [Web](../../apps/web/REQUIREMENTS.md) (the scripted writer and the allowance).

## Promises

- **DEV-P1** **One command starts the services.** After a restart of the computer it starts the database, what else the applications need, and Grafana with the logs, traces and measurements, each if it was set up. One more starts the applications, one says what runs and at which address, and one stops everything; only Phoenix has a start command of its own. What does not start is named with the reason. One gap is left: after a pull has replaced a file that a service reads, the commands can refuse that service.
  For: [local environments](../../docs/system/engineering-environment.md#local-environments), [operable by a person](../../docs/system/observability-and-operability.md#operator-control), [run Storyhand locally](../../docs/guides/fresh-clone-bootstrap.md#day-to-day).
- **DEV-P2** **Nothing is lost by itself.** Data, accounts and settings survive a stop, a restart and a repeated setup, and only an explicit command changes the structure of the data. The copies that durable execution keeps in object storage are the exception: they expire, as in the release. A command that empties a checkout on purpose, and a look at what a start would change, are not built yet.
  For: [explicit, preserving lifecycle](../../docs/system/engineering-environment.md#local-environments), [data survives everything but teardown](../../docs/system/observability-and-operability.md#infrastructure-lifecycle).
- **DEV-P3** **Two checkouts never touch each other.** Each has its own services, data, passwords and sign-in, and a command works on its own checkout only. No other computer can reach any of it, and what a person sends to sign in never goes to a program of another checkout. One gap is left: signing in to one checkout's Phoenix ends the sign-in to another's.
  For: [independent checkouts](../../docs/system/engineering-environment.md#local-environments), [distinct cookie names](../../docs/system/security-boundaries.md#development-and-release-separation), [bound to an explicit target](../../docs/system/observability-and-operability.md#infrastructure-lifecycle).
- **DEV-P4** **The computer keeps room for other work.** Only what was set up runs, and no service can take more than its share of memory. That a start is refused when too little memory or disk is left is not built yet.
  For: [local environments keep the workstation's headroom](../../docs/system/performance-and-capacity.md#admission-and-bounds), [no mandatory always-on services](../../docs/system/engineering-environment.md#local-environments).
- **DEV-P5** **Each program gets only the secrets that its work needs.** No command here prints one, and the application's inspection panels show private texts only after the developer has written so into the settings. One right is still too wide: the key to the stored files also allows managing the store.
  For: [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials), [development and release separation](../../docs/system/security-boundaries.md#development-and-release-separation).
- **DEV-P6** **A change to the API or to Web is seen at once.** While they run, an edit reaches them without a restart by hand, and a mistake in the code leaves the last good version running. The Worker, which may be in the middle of long work, takes an edit only when the developer restarts `pnpm dev`.
  For: [a safe edit loop](../../docs/system/engineering-environment.md#local-environments).
- **DEV-P7** **Anybody may look at the data, and nobody can break it that way.** A developer who knows no SQL sees a map of the tables or browses them, and a coding agent asks one question at a time. All rows can be seen, private texts included, except those that would let somebody sign in as another person. One command names the statements that cost the database the most.
  For: [see the database](../../docs/guides/database.md), [what is true now](../../.agents/project/running-system.md#which-source-answers-which-question), [the database at the design load](../../docs/system/performance-and-capacity.md#design-load), [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials).
- **DEV-P8** **A story can be played without a model and without money.** A scripted writer answers in the model's place and pays no heed to what was written to it. One option is to be the exception: whoever chooses it reaches the end of the story. All else on the way is the real thing.
  For: [Story Play](../../packages/domain/story-play/REQUIREMENTS.md) (SP-120, SP-121), [automated checks are provider-free](../../docs/system/engineering-environment.md#invariants), [write stories locally](../../docs/guides/story-play.md#scripted-story-writing).
- **DEV-P9** **Real money is spent only up to the amount the developer names.** One command gives an account that amount, and never lifts a freeze. That spending stops there is kept by Usage.
  For: [live writing](../../docs/guides/story-play.md#live-story-writing-optional), [Usage](../../packages/commerce/usage/REQUIREMENTS.md) (USG-P1).
- **DEV-P10** **Paying for a membership can be tried with test money.** While the applications run, what happens at the payment service reaches the developer's own copy. When it cannot, one line says why, and everything else runs.
  For: [test mode](../../docs/product/policies/membership-and-payments.md#test-mode), [Billing](../../packages/commerce/billing/REQUIREMENTS.md) (BIL-1, BIL-37).
- **DEV-P11** **What works here is not refused in the release.** The running applications may do in the database and in Redis what they need and no more, as in the release, so a missing right shows here first. Each service is a fixed copy, except that of the database, which can still change under its name.
  For: [environment parity](../../docs/system/compatibility-and-delivery.md#environment-parity), [encrypted copies expire](../../docs/system/privacy-and-data-lifecycle.md#erasure), [separate identities](../../docs/system/security-boundaries.md#secrets-and-credentials), [the release's database](../kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior) (PG-2, PG-17), [the release's cache](../kubernetes/platform/redis/REQUIREMENTS.md#required-behavior) (RDS-1, RDS-7).
- **DEV-P12** **One command manages the developer's Admin pages.** It turns them on for one account and renews them, and it lets the developer back in after an update that changed their rights. Another turns them off.
  For: [Admin](../../packages/domain/admin/REQUIREMENTS.md) (AD-4, AD-P10), [the API](../../apps/api/REQUIREMENTS.md) (API-67), [use local Admin](../../docs/guides/local-admin.md).

## Interface

### Offers

| Name | Kind | Statements |
| --- | --- | --- |
| `pnpm dev:setup` | command | DEV-5, DEV-7, DEV-13, DEV-34 |
| [`object-storage-expiry.sh <bucket> <days>`](object-storage-expiry.sh), run in a store's container, also by [`objects.sh`](../kind/objects.sh) | script | DEV-89, DEV-90, [KND-13](../kind/REQUIREMENTS.md#images-and-secrets) |
| `pnpm dev:up`, `pnpm dev:stop`, `pnpm dev:status` | command | DEV-3, DEV-14, DEV-26, DEV-27, DEV-32, DEV-41, DEV-49, DEV-59, DEV-86, DEV-87, DEV-89, DEV-90 |
| `pnpm dev:db`, `pnpm dev:migrate` | command | DEV-3, DEV-9, DEV-10, DEV-66 |
| `pnpm dev:service <service> <setup, up, ps, logs, stop or restart>`, for `redis`, `rabbitmq`, `temporal`, `objects`, `observability` and `phoenix` | command | DEV-3, DEV-7, DEV-8, DEV-14, DEV-54, DEV-55, DEV-59, DEV-80, DEV-82, DEV-89, DEV-90 |
| `pnpm dev` | command | DEV-12, DEV-29, DEV-42, DEV-43, DEV-45, DEV-84, DEV-85 |
| `bash scripts/dev.sh host-identity` | command | DEV-65 |
| `pnpm dev:data query`, `map`, `connect`, `statements` | command | DEV-22 to DEV-25, DEV-38, DEV-68 to DEV-70 |
| `pnpm dev:play prepare`, `provision-scripted`, `provision-live` | command | DEV-11, DEV-18, DEV-21, DEV-89, DEV-90 |
| `pnpm dev:admin setup`, `disable` | command | DEV-20, DEV-42 |
| `pnpm dev:load` | command | DEV-71, DEV-72, DEV-83 |
| `pnpm dev:load:money` | command | DEV-75 to DEV-79 |
| `pnpm dev:load:pages <pages> [failures]` | command | DEV-95 to DEV-99 |
| `script`, in `./scripted-model` | function | DEV-16, DEV-17, DEV-47, DEV-48, DEV-73, DEV-74 |
| `generation`, in `./scripted-model` | function | The record of a scripted reply that [WRK-83](../../apps/worker/REQUIREMENTS.md) reads |
| `./usage-operator`: the functions behind the two `provision` commands, and one for the end-to-end tests | functions | DEV-18, DEV-21 |

### Errors

Every refusal is one line that begins with `dev:`, and ends the command with a status other than zero.

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| `… already exists; setup never overwrites …` | This checkout, or this service of it, was set up before | Nothing | DEV-7 |
| `Docker does not answer …`, `the docker command was not found …` | Docker is not running or not there | Nothing | DEV-62 |
| `configuration for '<role>' is not in order: …` | A settings file, key or certificate is not in order; the rest of the line says which and why | Nothing | DEV-35, DEV-28, DEV-63, DEV-64 |
| `… is not running healthy; run: pnpm dev:up` | A service that the command needs is not there | Nothing | DEV-12, DEV-85 |
| `payment is set up with a test key and … is not …` | The message broker or story writing is missing, so no Worker would take payment events; the line names the setup command | Nothing | DEV-85 |
| `… resource is not owned by this checkout` | A container, volume or network of that name is not recognized | Nothing | DEV-8, DEV-41 |
| `object storage did not take the expiry rule` | The store did not accept or turn on the rule; the line before says which | The store may run without the rule | DEV-90 |
| `<service> failed`, with the end of its own message | That service did not start or stop | The others were started or stopped | DEV-3, DEV-26, DEV-27 |
| `Stripe events are not forwarded: <why>` | Payments cannot be tried; `pnpm dev` itself goes on | Nothing | DEV-52 |
| `provision-live` names what is wrong with the e-mail or amount | Nobody signed up with it, or it is no amount in USD | Nothing | DEV-18 |

### Configuration

The files are listed in the [README](README.md#local-files-ignored-by-git-never-committed); setup writes them, and the lines below are what a person adds.

| Setting | Required | Checked by | Statements |
| --- | --- | --- | --- |
| The Docker context and the ports that are given to `setup` | Yes | `setup` | DEV-5, DEV-7 |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` in `.env.api` | To sign in | The API | DEV-42 |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_MEMBERSHIP_PRICE_ID` in `.env.api` | No | The launcher, then Billing | DEV-28, DEV-29 |
| `DEV_INSPECTORS` in `.env.api`, `OFFSCREEN_DEV_WORKBENCH` in `.env.web` | No | The launcher | DEV-45 |
| `STORYTELLER_REVISION_CACHE` in `.env.play` | No | The API and the Worker | [API-86](../../apps/api/REQUIREMENTS.md), [WRK-66](../../apps/worker/REQUIREMENTS.md) |
| `.env.play.route.json`, `MODELS_API_KEY` in `.env.play.provider` | For a live model | The launcher | DEV-35, DEV-42 |
| `OFFSCREEN_E2E_MODEL_LOG`, `OFFSCREEN_E2E_MODEL_NO_COST`, read by the scripted writer | No | Nobody | DEV-47, DEV-48 |

## Required behavior

"Every service" means the database, Redis, RabbitMQ, Temporal, object storage, the [Grafana group](../platform/observability/dev/REQUIREMENTS.md) and [Phoenix](../platform/observability/phoenix/REQUIREMENTS.md).

### Services

- **DEV-31** Only the database belongs to every checkout: each other service runs only after somebody has set it up. (for DEV-P4)
- **DEV-2** The image of every service is pinned by its digest. (not built)
  Without it, the same name could bring another program tomorrow, here and not in the release. (for DEV-P11)
- **DEV-54** The commands of the Grafana group and of Phoenix never fetch an image.
  Without it, a start could download gigabytes unasked. (for DEV-P4)
- **DEV-3** The command that starts or restarts a service returns only when it is ready: by its health check, or for the Grafana group (OBG-20) and Phoenix by an answer through its port.
  Otherwise the command fails in time, names the service and leaves it in place.
  Without it, a broken service would be reported as started. (for DEV-P1)
- **DEV-4** Every service runs under a memory limit. (for DEV-P4)
- **DEV-32** If the computer has too little free memory or disk for the services to be started, or this cannot be read, the command refuses before it starts one. (not built) (for DEV-P4)
- **DEV-41** After a file that a service reads has been replaced, as by a pull, every command still takes the service for this checkout's own, and a restart makes it use the new file. (not built)
  Without it, starting, stopping and `pnpm dev` are all refused until somebody removes the container by hand. (for DEV-P1)

### One checkout, its own services

- **DEV-5** A checkout has two Compose projects, one for Phoenix and one for all else, named after its folder.
  Its ports, its secrets and the names of its sign-in cookies, those of the application and of Grafana, are its own too.
  Without it, two could not run side by side, and one sign-in would end the other. (for DEV-P3)
- **DEV-6** Every published port binds to `127.0.0.1`. (for DEV-P3)
- **DEV-88** Only programs and browser pages of this computer use the web page of a checkout's Temporal: it answers a request whose one host is `127.0.0.1` or `localhost`, with any port, and refuses every other. (for DEV-P3)
- **DEV-7** Setup writes the files of a checkout, or of a service, once, and changes nothing in Docker.
  If one of them exists, or two ports of the checkout would be equal, it refuses and changes nothing (one port: DEV-58).
  Without it, a second setup would replace the password of a database that keeps the old one. (for DEV-P2)
- **DEV-58** The setup of every service also refuses the port on which the Worker tells its health. (not built)
  Without it, the Worker or that service fails at its start. (for DEV-P1)
- **DEV-34** The secrets that setup makes are random, differ from each other and stand in files that only their owner can read, and no command prints one. (for DEV-P5)
- **DEV-35** If a settings file belongs to another checkout, can be read by others, is a link, or holds a line that it may not hold, whatever needs it is refused, and no value from it is printed. (for DEV-P3, DEV-P5)
- **DEV-8** A command acts only on the two projects of its checkout.
  If a container of that name was created from another folder, it refuses, and never stops, removes, adopts or changes it. (for DEV-P3)
- **DEV-55** An unknown, missing or surplus argument is refused before anything is changed. (for DEV-P2)
- **DEV-56** What a start would change can be shown without changing it. (not built)
  Without it, a person learns only afterwards that a service was replaced. (for DEV-P2)

### Database

- **DEV-9** When the database is empty, its first start creates two logins, one for changing the structure and one for the running applications.
  The second reads and writes rows and takes the next value of a sequence, sets none, and creates nothing, temporary tables included.
  Without it, a statement could work here that the release refuses. (for DEV-P5, DEV-P11)
- **DEV-66** The database server writes to its log no line about a refused statement, as the release's does ([PG-18](../kubernetes/platform/postgres/REQUIREMENTS.md#required-behavior)).
  Without it, private text that the database refuses would be in the log. (for DEV-P11)
- **DEV-10** Only `pnpm dev:migrate` changes the structure of the application's data ([schema changes](../../docs/system/compatibility-and-delivery.md#schema-changes)). (inspection)
  Without it, starting an unfinished branch could change the data for good. (for DEV-P2)

### Looking at the data

- **DEV-22** `pnpm dev:data query <statement>` runs one `psql` statement, SQL or a description such as `\d story`, on this checkout's database and prints its result. (for DEV-P7)
- **DEV-23** Every way of looking uses the login `game_viewer`, which can change nothing, runs a statement for at most 30 seconds and holds at most six connections.
  Without the limits, a large question could take the database away from the applications. (for DEV-P7)
- **DEV-38** `game_viewer` sees the structure of every table, and the rows of every table except `account`, `session` and `verification`, which hold live credentials. (for DEV-P5, DEV-P7)
- **DEV-24** `pnpm dev:data map [port]` draws the tables of the running database, except the list of migrations and the archive of Usage: one map of all, and one for each area with the tables it points to.
  It serves them on `127.0.0.1` until stopped, and names a table that belongs to no area. (for DEV-P7)
- **DEV-25** `pnpm dev:data connect` renews the login and prints what a database client needs: host, port, database, login, and the file that holds the password, never the password.
  `query` and `map` create the login where it is absent. (for DEV-P5, DEV-P7)
- **DEV-68** `pnpm dev:data statements` lists the statements on this checkout's database that took the most time in all, each with its count, mean time, rows and login.
  It first renews the login and adds, where absent, what the list needs, so a database from before has it after `pnpm dev:up`. (for DEV-P7)
- **DEV-69** The server keeps these counts with [`pg_stat_statements`](https://www.postgresql.org/docs/18/pgstatstatements.html), of `SELECT`, `INSERT`, `UPDATE`, `DELETE` and `MERGE` only.
  A statement's text is kept as it was sent, its constants replaced by numbers where PostgreSQL can, so no value sent as a parameter is in it.
  Without it, a password or the text of a story could be read there. (for DEV-P5, DEV-P7)
- **DEV-70** Of the logins, only `game_viewer` and the bootstrap one can read these counts: the login of the applications cannot. (for DEV-P5)

### Measuring at the design load

- **DEV-71** `pnpm dev:load` lists the slow statements of the server packages' integration tests on a database at the [design load](../../docs/system/performance-and-capacity.md#design-load), and the time it took.
  Each runs with bound values, as the application sends it.
  The database is one container, limited in memory and processors, which the command removes when it ends, also after Ctrl-C. (inspection) (for DEV-P7)
- **DEV-83** A value that names nothing in the invented data is measured as the commonest one of its column, but a word from a fixed list, such as a state, stays as it was sent.
  Without it, a question about unfinished attempts would be measured as one about finished ones. (for DEV-P7)
- **DEV-72** It fills and measures only the server that it has started itself, and refuses any other.
  Without it, invented rows could be written into a database that somebody uses. (for DEV-P2, DEV-P3)
- **DEV-75** `pnpm dev:load:money` measures Usage's changes of money a second for 24 accounts at once, without and with a delay to the database.
  It prints changes and steps a second, times, refusals, round trip and the objective of 1,250 with the delay ([issue 630](https://github.com/DenisSkulovic/offscreen-rpg/issues/630)), and ends well also below it. (for DEV-P7)
- **DEV-76** Its database is a limited container of its own with durable commits, removed when the command ends, also after Ctrl-C, and it refuses any other server, as in DEV-72.
  Without it, a figure would mislead, or invented rows could reach a database in use. (inspection) (for DEV-P2, DEV-P3)
- **DEV-77** The delay is 1 ms on every message from the program to the database, in the order sent; answers are not delayed.
  Without it, the time a lock is held over a network is not seen, and figures of two runs do not compare. (for DEV-P7)
- **DEV-78** It prints how loaded the computer was before it began, and says when that was enough to make the figures too low.
  Without it, a disturbed figure is taken for the truth. (for DEV-P7)
- **DEV-79** A change refused as `busy` is tried again and counted; any other refusal or answer ends the measurement with an error.
  Without it, a broken measurement would print a figure. (for DEV-P7)
- **DEV-95** `pnpm dev:load:pages <pages>` opens that many story pages, 250 unless given, on one API process and services of its own, without paid calls.
  It plays quiet pages, a story that changes often and pages that ask, each for 30 seconds or another multiple of 15 in `LOAD_SECONDS`, then as long with ordinary requests, and prints the cost. (for DEV-P7)
- **DEV-96** It ends with an error if a page has not learned of the last change of its story within 30 seconds, or a read failed.
  Without it, a lost page would pass as a measurement. (for DEV-P7)
- **DEV-97** It measures only the database and the Redis that it has started itself, refuses any other, and removes both and the API process when it ends, also after Ctrl-C.
  Without it, invented rows could be written into a database that somebody uses. (for DEV-P2, DEV-P3)
- **DEV-98** With `failures` the command plays instead Redis away for 10 seconds, the database away for 10 seconds, the API process stopped, and it killed, each of the last two followed by a new process on the same port.
  Pages come back as a browser does, and stories change while the part is away. (for DEV-P7)
- **DEV-99** For each failure it prints how the returns and the reads of the pages are spread over time, and what ordinary requests meet meanwhile.
  A page that has not learned of the last change 60 seconds after the part came back makes it end with an error; a read or request that failed is counted only.
  Without the count, an outage would look free of cost. (for DEV-P7)

### Object storage and cache

- **DEV-11** `pnpm dev:play prepare` writes the settings of story writing, publishes the built-in Storytellers and creates the bucket of this checkout when it is absent; it never empties or deletes one.
  Without the bucket, a large step of the Worker fails (TP-10). (for DEV-P1, DEV-P2)
- **DEV-89** What durable execution stores in the bucket of this checkout (`temporal/`) expires five days after it was written, as in the release of the local cluster ([OS-8](../kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior)).
  It is the bucket's only rule: nothing else expires, above all no picture.
  Without it, every text of a story, an erased one too, stays for good. (for DEV-P2, DEV-P11)
- **DEV-90** `pnpm dev:service objects up`, so also `pnpm dev:up`, and `pnpm dev:play prepare` put DEV-89 into force on an existing bucket too; again changes nothing.
  The store sets a lifetime only when it writes: what it took in before keeps none.
  Without it, a store from before would never have the rule. (for DEV-P11)
- **DEV-40** The generated key with which the applications reach object storage opens this checkout's bucket alone and allows no management of the store. (not built) (for DEV-P5)
- **DEV-15** The Redis login of the applications may do what they need and nothing else.
  It runs the commands that they use, and publishes and listens on the channels `story:*:hint`, which tell that a story has changed, one by one or all at once (SP-180, CA-24).
  Without it, a command that the release refuses would be noticed only there. (for DEV-P11)

### The message broker

- **DEV-80** RabbitMQ is set up with an AMQP and a management port.
  It loads the [release's topology](../kubernetes/platform/rabbitmq/REQUIREMENTS.md#required-behavior) (MQ-6 to MQ-8), with passwords that setup makes for `api` and `billing-worker`.
  Its messages outlive a stop and a new container. (for DEV-P2, DEV-P11)
- **DEV-82** A third login of the broker, `developer`, sees the queues on the management page and can neither send nor take.
  Without it, nobody could see how many messages are dead letters. (for DEV-P5, DEV-P7)

### Applications

- **DEV-12** `pnpm dev` starts the API and Web, and the Worker where story writing is set up, against this checkout's running services.
  If one that they need does not run, it starts nothing and names `pnpm dev:up`.
  A faulty Admin or Worker setting stops it too. (for DEV-P1)
- **DEV-42** Each process gets only what it needs: Web no service credential, none a password or signing secret of Grafana or Phoenix.
  The API and the Worker get the database login of running applications and no stronger one, except the API that of local Admin while it is on.
  Only the Worker gets a live model's key and Phoenix's. (for DEV-P5)
- **DEV-13** Web reaches the API over TLS with a certificate that is made for each checkout, that Web alone trusts and that only DEV-65 replaces.
  Without it, another program on that port could be handed somebody's sign-in. (for DEV-P3)
- **DEV-43** While `pnpm dev` runs, an edit reaches the API and Web by itself, and one that does not compile leaves the version that runs as it is.
  The Worker, which may be in the middle of long work, is never restarted by an edit. (demonstration) (for DEV-P6)
- **DEV-45** Inspecting stories is off until `DEV_INSPECTORS` and `OFFSCREEN_DEV_WORKBENCH` stand in the checkout's own files; the same names in the caller's shell change nothing. (for DEV-P5)
- **DEV-60** A command that checks the database before it starts an application reads the base configuration of its checkout once.
  Without it, the start of the Worker runs the same program eight times for one answer. (for DEV-P1)
- **DEV-61** The launcher's own programs keep what Node compiled for them in `node_modules/.cache/offscreen-dev/`, and no application is told of it.
  Without it, each of the many programs of one start compiles the same files again, and the start of the Worker takes about twice as long. (for DEV-P1)

### What a refusal says

- **DEV-62** A command that needs Docker, while Docker does not answer or its command is not found, says so and how to start it.
  It never reports this as a fault of the Docker context.
  Without it, the developer looks for a fault in settings that have none. (for DEV-P1)
- **DEV-63** A refusal of a settings file, a key or the certificate names the file, the setting or line and what is wrong, never a value.
  For wrong rights it names the command that sets them.
  It advises `pnpm dev:setup` only where nothing was set up.
  Without it, the developer is sent to a command that refuses. (for DEV-P1, DEV-P5)
- **DEV-64** A command that needs the API's certificate after it has expired says that it has, and names the command of DEV-65.
  `pnpm dev` then starts nothing. (for DEV-P1)
- **DEV-65** `bash scripts/dev.sh host-identity` replaces this checkout's certificate and key where the certificate has expired or the key does not match it, and changes nothing else.
  Anything else it refuses and leaves as it is.
  Without it, after a year or an interrupted renewal, files are moved by hand. (for DEV-P1, DEV-P2)

### Paying with test money

- **DEV-28** `.env.api` may hold the three Stripe settings of BIL-1: all three lines or none; an empty one counts as not set.
  They reach the API. Beside it only the forwarder of DEV-29 gets the key, as its only secret, and the Worker the key and the price where it runs `billing` (DEV-84). (for DEV-P5, DEV-P10)
- **DEV-29** When the Stripe key is a test key, `pnpm dev` also forwards the account's Stripe events to this checkout's API, through the Stripe CLI, and stops this with the rest.
  Nothing that it prints shows the key or the webhook secret.
  Without a test key, nothing of it is started or said. (for DEV-P5, DEV-P10)
- **DEV-52** If the CLI is not installed, the account does not answer, `STRIPE_WEBHOOK_SECRET` is not the one that the CLI signs with, or the CLI ends by itself, one line says that events are not forwarded and why, and the applications run all the same. (for DEV-P10)
- **DEV-84** With a test key and the broker set up, the API gets the broker's login `api`, and the Worker also runs `billing` with what it asks ([WRK-108](../../apps/worker/REQUIREMENTS.md)).
  Together they stay within the connections of their database login.
  Otherwise neither gets a broker login.
  Without it, a stored payment event would have no taker here. (for DEV-P5, DEV-P10)
- **DEV-85** With a test key, `pnpm dev` starts nothing unless the broker and story writing are set up and the broker runs.
  It names the broker's setup command, `pnpm dev:play prepare` or `pnpm dev:up`.
  Without it, no Worker would take the events of a payment. (for DEV-P1, DEV-P10)

### Accounts and allowances

These commands use the login that may change the structure, which on a developer's computer may also set allowances ([AD-P10](../../packages/domain/admin/REQUIREMENTS.md#promises)).

- **DEV-18** `pnpm dev:play provision-live <email> [usd]` creates the account of a signed-up person when it is absent, and sets its live lifetime allowance to the amount, with at most six decimals; without one it changes none.
  Nothing else needs approval before it is spent.
  It sets no limit for the platform and never unfreezes spending. (for DEV-P9)
- **DEV-21** `pnpm dev:play provision-scripted` sets the scripted allowance of every account and the scripted limits that hold for all accounts together, each only where there is none, and touches no live limit. (for DEV-P8)
- **DEV-20** `pnpm dev:admin setup <email>`, run again for the same person, gives the existing Admin login the rights that this version lists before it checks them.
  If that fails, the message says so, and that the rights are as they were.
  The API's refusal of a login with other rights names this command. (for DEV-P12)
- **DEV-57** `pnpm dev:admin disable` turns local Admin off from the next start of the API, and removes no right and no data. (for DEV-P12)

### The scripted writer

- **DEV-16** The scripted writer reads only the structure of a request: setup, opening or continuation, whether tool results are present, which files its own earlier reply wrote, and the tools offered.
  The prompts and every other text change nothing, except that DEV-73 reads the chosen option.
  It refuses a request that does not offer `submit`. (for DEV-P8)
- **DEV-47** Its texts vary by a count of its calls and never at random.
  Where a call log is configured, the count is the log's; otherwise it starts at the second in which the process started.
  Without it, a restarted Worker would write the text of the earlier one again. (for DEV-P8)
- **DEV-17** A setup gets two short documents, one at hand, one new each time, and no passage.
  An opening gets two and a titled lorem ipsum Markdown passage offering one picture; a continuation revises one.
  Each passage has two to five options (except DEV-73), the first styled, and the scene of a cave, snowfield or kitchen in turn. (for DEV-P8)
- **DEV-73** Where the chosen option has the writer's one fixed label for an ending, the continuation submits a passage that ends the story ([SP-428](../../packages/domain/story-play/REQUIREMENTS.md#the-end-of-a-story)).
  Without it, an ended story could be shown only with a paid model. (for DEV-P8)
- **DEV-74** Every other passage that it writes offers that label, and never as the first option.
  Without it, a test that takes the first option would end its story by accident. (for DEV-P8)
- **DEV-48** Its reply states token counts and a cost; with `OFFSCREEN_E2E_MODEL_NO_COST` set, it states the counts and no cost, as a supplier may.
  Without it, charging could be tried only with real money. (for DEV-P8)

### Starting, stopping and starting afresh

- **DEV-26** `pnpm dev:up` starts the database and each of Redis, RabbitMQ, Temporal, object storage and the Grafana group that is set up.
  A start leaves a service that runs by an unchanged definition as it is.
  One that does not start is named, with its reason, and the others start all the same. (for DEV-P1)
- **DEV-59** Starting the Grafana group makes each of its stopped members anew, with the files that are now in the checkout; a member that runs stays as it is.
  Without it, Docker refuses to start a member whose folder a pull has replaced, until somebody removes the member by hand. (for DEV-P1)
- **DEV-27** `pnpm dev:stop` stops every service of this checkout; one that does not stop is named, and the others stop all the same. (for DEV-P1, DEV-P4)
- **DEV-49** `pnpm dev:status` prints one line for each service: up, not healthy, stopped, not set up or unknown, and the address of each one that is set up.
  For the unknown ones it says each reason once.
  This, `ps` and `logs` only read. (for DEV-P1)
- **DEV-86** `pnpm dev:status` also prints one line for each page and readiness address of Web, Admin, the API, the Worker, Grafana, Temporal, RabbitMQ and Phoenix: its full address, and whether it is up, not healthy, offline or not set up.
  Without it, the developer gathers ports from several files. (for DEV-P1)
- **DEV-87** Where such a page asks for a login of this checkout, its line names the user and the file with the password, never the password.
  Without it, the developer searches the guides for it, or a secret stands in a terminal. (for DEV-P1)
- **DEV-14** No command but that of DEV-50 deletes a volume: stopping, restarting or replacing a service keeps its volumes. (for DEV-P2)
- **DEV-50** Deleting the data of a checkout, its Grafana group and Phoenix included, is a command of its own, which names the projects and asks for confirmation. (not built)
  Without it, a person deletes volumes by hand and can take those of another checkout. (for DEV-P2, DEV-P3)

## Services

None: the unit is Compose definitions, a launcher and short commands that a person runs, with no server-side logic of its own.

## Folders

None: the unit has no `src/`; its [README](README.md#files) says what each file is for.

## Owned data

`<project>` is the name of the checkout's Compose project.

| Data | Kept until | Erased by | Statements |
| --- | --- | --- | --- |
| Volume `<project>_pgdata`: the database | Somebody deletes it | The developer, by hand; a command is not built | DEV-9, DEV-14, DEV-50 |
| Volume `<project>_objects-data`: the stored files | Somebody deletes it; the payloads of durable execution expire by DEV-89 | The store, for those payloads; the developer, by hand, for the rest; a command is not built | DEV-11, DEV-14, DEV-50, DEV-89 |
| Volume `<project>_temporal-data`: the histories of background work | Temporal's retention passes, or it is deleted | Temporal; the volume by hand | DEV-14, DEV-50 |
| Volume `<project>_rabbitmq-data`: messages that wait | Their taker acknowledges them, or a limit of MQ-6 or MQ-7 | RabbitMQ; the volume by hand | DEV-14, DEV-80 |
| Redis: change notices and counts, in memory | Redis stops or needs the room | Redis | DEV-15 |
| `node_modules/.cache/offscreen-dev/`: compiled code of the launcher | Somebody deletes it | The developer, or an install from nothing | DEV-61 |
| `.env.*` and `.offscreen-dev-runtime/`: settings, keys, certificate | Somebody deletes them | The developer, by hand | DEV-7, DEV-13, DEV-34, DEV-35 |

## Invariants

None: what holds in every execution is said with each command above, and the integrity of the data is the matter of the packages that write it.

## Bounds

| Policy value | Value | Serves |
| --- | --- | --- |
| Memory of a service | `deploy.resources.limits` in the root `compose*.yaml` files | DEV-4 |
| How long a stored payload of durable execution lives | 5 days, in [`dev-actions.sh`](../../scripts/dev-actions.sh) | DEV-89 |
| How long an address may take to answer | `ANSWER_MS` in [`status-report.ts`](status-report.ts) | DEV-86 |
| How long a start waits | `healthcheck` in the same files, and `START_BOUND_MS` in [`observability-group.ts`](observability-group.ts) and [`phoenix.ts`](phoenix.ts) | DEV-3 |
| Scripted limits of play | `SCRIPTED` in [`usage-operator.ts`](usage-operator.ts) | DEV-21 |
| What a start needs to be let in | None yet; the guide of the Grafana group names about 4 GiB of memory and 5 GiB of disk | DEV-32 |

## Best effort

None: what the forwarder of DEV-29 cannot deliver is listed under [Not required](#not-required).

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | DEV-6, DEV-88, DEV-8, DEV-9, DEV-23, DEV-42, DEV-70; whoever uses this computer as the developer may run every command. |
| Untrusted input | DEV-18, DEV-35, DEV-55, DEV-88 |
| Secrets and personal data | DEV-25, DEV-34, DEV-38, DEV-69, DEV-87, DEV-40, DEV-42; the texts here are the developer's own, never another person's. |
| Concurrent calls | DEV-5, DEV-7; two starts of one service meet in Docker Compose. |
| Repetition and retry | DEV-7, DEV-18, DEV-20, DEV-21, DEV-26 |
| A dependency fails | DEV-3, DEV-12, DEV-26, DEV-52 |
| Atomicity | DEV-7: a setup that breaks off in the middle leaves files behind, and the next one refuses until a person has looked. |
| Retention and erasure | DEV-14, DEV-50, DEV-89 |
| Telemetry | None: the commands print to the person who runs them; the applications report to the Grafana group. |
| Paid or external calls | DEV-18, DEV-29, DEV-42; `pnpm dev:data map` fetches two programs from the internet. |

## Not required

- Catching up with Stripe events that came while nothing forwarded them: a payment with test money can simply be tried again.
- One Compose definition for all services: each has a file of its own, and only what was set up is started (DEV-31).
- Comparing versions with the release: the sets of the release do it, for [PostgreSQL](../kubernetes/platform/postgres/REQUIREMENTS.md) (PG-2) and [Redis](../kubernetes/platform/redis/REQUIREMENTS.md) (RDS-1), and that of Temporal is to do so.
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
- **Defect:** no command deletes the data of a checkout, of the Grafana group or of Phoenix. The volumes of a removed worktree stay on the disk, and no command finds them again, because the project's name comes from the folder that is gone. Decides: the tech lead, how. Waits: DEV-P2, DEV-50.
- **Defect:** nothing looks at free memory or disk before services start, though the [system](../../docs/system/performance-and-capacity.md#admission-and-bounds) asks for it. Decides: the tech lead, how and at which amounts. Waits: DEV-P4, DEV-32.
- **Defect:** the key to object storage that the API and the Worker hold may read and write every bucket and manage the store, against [secrets and credentials](../../docs/system/security-boundaries.md#secrets-and-credentials). Decides: the tech lead, how. Waits: DEV-P5, DEV-40.
- **Defect:** the image of PostgreSQL has a version and no digest, in [`compose.yaml`](../../compose.yaml). Decides: the tech lead. Waits: DEV-P11, DEV-2.
- **Defect:** nothing shows what a start would change, though the [lifecycle](../../docs/system/observability-and-operability.md#infrastructure-lifecycle) asks for it. Decides: the tech lead, how. Waits: DEV-P2, DEV-56.
- **Defect:** only the setup of Phoenix compares its port with the one on which the Worker tells its health; that of the Grafana group, Redis, Temporal and object storage takes the same one without a word ([`optional-ports.ts`](config/optional-ports.ts)). Decides: the tech lead. Waits: DEV-P1, DEV-58.
- **Defect:** `pnpm dev:data map` fetches its drawing program outside the lockfile. Its own version is exact, those of its many parts are not, against [third-party code](../../docs/system/security-boundaries.md#third-party-code). Decides: the tech lead, how. Waits: DEV-24.
- **Defect:** the launcher `scripts/dev-actions.sh` is some 900 lines of shell, a part of them JavaScript inside a text, which is hard to check and to change. Decides: the tech lead, as a change of its own after the older identity checks are gone ([#331](https://github.com/DenisSkulovic/offscreen-rpg/issues/331)).
- **Defect:** the services for the integration and end-to-end tests (`scripts/test-services.sh`) run without a memory limit, and two of them keep their data in memory, so a test run can use up the computer's memory. Decides: the tech lead, at which amounts, from a measured full run. Waits: DEV-P4, DEV-4 ([#332](https://github.com/DenisSkulovic/offscreen-rpg/issues/332)).
- **Defect:** `usage-database.ts` and `usage-operator.integration.ts` import the part of Usage that is reserved for Admin. No check reads this folder, so it passes unnoticed. Decides: the tech lead, another way in or a rule that allows it with a reason ([#318](https://github.com/DenisSkulovic/offscreen-rpg/issues/318)).

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** what stops the services from filling the disk? Their own output has no limit, unlike that of the Grafana group, and neither have the volumes. Recommended: the limit on output that the group has. Decides: the tech lead. Waits: DEV-P4.
