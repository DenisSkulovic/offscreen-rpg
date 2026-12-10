# Write stories locally

**Guide.** Set up story writing in your checkout, with the scripted model and optionally a live OpenRouter model, and inspect what the Storyteller did. **Reader:** a contributor whose checkout already [runs locally](fresh-clone-bootstrap.md).

Story writing adds three services to the checkout (Redis, a Temporal dev server and SeaweedFS object storage) and runs the Worker with the Story Play role beside the API and Web. The Worker writes through Temporal; the API and Worker exchange progress hints through Redis; documents go to object storage ([deployment view](../architecture/deployment.md#development)). What each service guarantees is in [`infra/development/`](../../infra/development/README.md#requirements).

## Prerequisites

- The checkout runs locally and you have signed in with GitHub at least once ([run Storyhand locally](fresh-clone-bootstrap.md)).
- Free host ports, different from each other and from the checkout's other ports: `<redis-port>`, `<temporal-port>`, `<temporal-ui-port>`, `<objects-port>` and `<worker-health-port>`.
- For a live model only: an OpenRouter API key of your own. Live writing spends money on that key.

## Steps

### Scripted story writing

1. Stop `pnpm dev` if it is running.

2. Set up and start the three services. Each `setup` runs once per checkout and writes private, Git-ignored files; `up` waits until the service is healthy.

   ```sh
   pnpm dev:service redis setup <redis-port>
   pnpm dev:service redis up
   pnpm dev:service temporal setup <temporal-port> <temporal-ui-port>
   pnpm dev:service temporal up
   pnpm dev:service objects setup <objects-port>
   pnpm dev:service objects up
   ```

   Each service also takes `ps`, `logs`, `stop` and `restart`. `stop` keeps the data; the Redis cache holds none.

3. Prepare story writing:

   ```sh
   pnpm dev:play prepare <worker-health-port>
   ```

   It writes `.env.play` once, creates the object storage bucket if it is absent, grants this local database's runtime role the Usage privileges that local development needs (`infra/development/usage-custody-grants.sql`), and publishes the built-in Storytellers from `content/storyteller`. Rerunning it is safe; rerun it after recreating the database.

4. Give the scripted model a Usage lane and a simulated allowance:

   ```sh
   pnpm dev:play provision-scripted-lane
   ```

   It creates or reuses the scripted lane and gives it a simulated policy where it has none: 1000 units per day and in total for the platform, 20 units for every enabled payer. It never replaces a policy and never touches the live lane. Rerun it after a new account signs up, to give that account its scripted allowance.

5. Start everything:

   ```sh
   pnpm dev
   ```

   With `.env.play` present, `pnpm dev` refuses unless Redis, Temporal and object storage are running and healthy, then starts the Worker with the API and Web.

6. Open `http://127.0.0.1:<web-port>/stories/new?scripted=true` and start a story. Without `?scripted=true` the story uses the live model when one is configured.

### Live story writing (optional)

1. Create two private files in the checkout root, mode `0600`, and never commit or paste them:
   - `.env.play.route.json`: the live writer route, in the same shape as [`infra/development/scripted-route.json`](../../infra/development/scripted-route.json) but declaring the live OpenRouter transport.
   - `.env.play.provider`: one line, `MODELS_API_KEY=<openrouter-key>`. Only the Worker receives it.

2. Create the live lane and your payer, with `<email>` the address of your signed-up account:

   ```sh
   pnpm dev:play provision-live <email>
   ```

   It prints a configuration digest and asks you to approve it by typing it back. On first run it creates a disabled live lane with its platform policy, writes the receipt `.env.play.live-bootstrap.json` and gives your payer a zero live allowance. It reuses what already exists and never grants allowance. An interrupted first run replays from the receipt.

3. Enable the lane:

   ```sh
   pnpm dev:play activate-live-lane
   ```

   It prints an activation digest to approve the same way and writes `.env.play.live-activation.json`. It grants no allowance.

4. Give your account a live allowance in [local Admin](local-admin.md).

5. Restart `pnpm dev`. Restart it again whenever you change the route or provider file.

### Inspection panels (optional)

The panels beside a story show what the Storyteller did. They are for local development only and apply to stories started with inspection on.

1. Signed in, open `http://127.0.0.1:<web-port>/api/me` and copy your `id`.
2. Add the line `OFFSCREEN_DEV_WORKBENCH=1` to `.env.web`.
3. Add the line `DEV_INSPECTORS=<id>` to `.env.api` (several IDs separated by commas, no spaces).
4. Restart `pnpm dev`.
5. Start a new story with **Inspect (developer)** ticked.

To turn the panels off, remove both lines and restart. Only these files turn them on; the launcher ignores your shell.

## Result

- A story started at `/stories/new?scripted=true` opens and the Storyteller's text arrives, with progress shown while it writes.
- With the live lane enabled and an allowance granted, a story started at `/stories/new` is written by the live model and its cost is charged to your Usage account.
- With inspection on, a story started with **Inspect (developer)** ticked shows the panels.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `pnpm dev` or `dev:play` says a service is not running healthy | Redis, Temporal or object storage is stopped | `pnpm dev:service <service> up` for the named service |
| `prepare` refuses a port | The Worker health port collides with another port of the checkout | Choose another port |
| Redis is refused as inconsistent | It was set up before the hint channels existed | `pnpm dev:service redis stop`, remove its container, delete `.env.redis.ports`, `.env.redis.probe`, `.env.redis.runtime` and `.offscreen-dev-runtime/redis`, then set it up again; the cache holds no data |
| A story cannot start: no allowance | The account has no payer policy on the lane | Rerun `pnpm dev:play provision-scripted-lane` (scripted) or grant an allowance in [local Admin](local-admin.md) (live) |
| `provision-live` refuses | A second live lane or payer, a lane that does not match the route, or a disabled payer | Inspect the message; it changes nothing when it refuses |
| Worker or Story Play edits have no effect | `pnpm dev` does not restart the Worker on edits | Restart `pnpm dev`; Ctrl-C lets the Worker finish its in-flight work first, a second Ctrl-C forces it |
| The launcher says the `api` or `web` configuration is invalid after adding an inspection line | The line is malformed, or `DEV_INSPECTORS` is set without story writing | Run `node infra/development/config.mjs emit api >/dev/null` (or `emit web`) to see why; keep `>/dev/null`, the output contains secrets |
