# Write stories locally

**Type:** guide. **Task:** Set up story writing in your checkout, with the scripted model and optionally a live OpenRouter model, and inspect what the Storyteller did. **Reader:** a contributor whose checkout already [runs locally](fresh-clone-bootstrap.md).

Story writing adds three services to the checkout (Redis, a Temporal dev server and SeaweedFS object storage) and runs the Worker with the Story Play role beside the API and Web. The Worker writes through Temporal; the API and Worker exchange progress hints through Redis; documents go to object storage ([deployment view](../architecture/deployment.md#development)). What each service guarantees is in [`infra/development/`](../../infra/development/REQUIREMENTS.md).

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

   From then on `pnpm dev:up` starts all of them with the database, and `pnpm dev:status` shows them. Each service also takes `ps`, `logs`, `stop` and `restart`. `stop` keeps the data; the Redis cache holds none.

3. Prepare story writing:

   ```sh
   pnpm dev:play prepare <worker-health-port>
   ```

   It writes `.env.play` once, creates the object storage bucket if it is absent, and publishes the built-in Storytellers from `content/storyteller`. Rerunning it is safe; rerun it after recreating the database.

4. Give scripted stories their simulated Usage limits:

   ```sh
   pnpm dev:play provision-scripted
   ```

   It sets the scripted limits that are missing: 1000 simulated USD per day and in total for the platform, 20 for every Usage account. It never changes an existing limit and never touches live limits. Rerun it after a new account is created, to give that account its scripted allowance.

5. Start everything:

   ```sh
   pnpm dev
   ```

   With `.env.play` present, `pnpm dev` refuses unless Redis, Temporal and object storage are running and healthy, then starts the Worker with the API and Web.

6. Open `http://127.0.0.1:<web-port>/stories/new`, tick **Scripted run (developer)** and start a story. The story is set up first; open it and press **Write the first passage**. The scripted writer ignores what you write and answers with two short documents, then lorem ipsum passages and options, with the scene of a cave, a snowfield or a kitchen and a style on the first option. Unticked, the story uses the live model; with none configured, **Begin** stays disabled until the box is ticked.

### Live story writing (optional)

A coding agent makes a live call only as [spending](../../.agents/project/spending.md#when-a-live-call-is-allowed) allows.

1. Create two private files in the checkout root, mode `0600`, and never commit or paste them:
   - `.env.play.route.json`: the live writer route, in the same shape as [`infra/development/scripted-route.json`](../../infra/development/scripted-route.json) but declaring the live OpenRouter transport and `"supplier": "openrouter"`. Its `capMicrousd` needs `setup`, `opening` and `continuation`, or the API and Worker refuse to start: give `setup` the most an opening could cost and `opening` what a continuation costs. An opening that was begun before a story was set up first, and failed, is retried under this new, smaller `opening` amount. Do not copy the example's model, prices and limits: take them from the table below. An answer that reaches the output limit is cut off, and the attempt fails.

     | Field | `openai/gpt-6-luna` | For any model |
     | --- | --- | --- |
     | `modelId` | `openai/gpt-6-luna` | The name on the [model's page](https://openrouter.ai/models) |
     | `providerId` | `openai` | A host that keeps no data and supports `max_tokens`; Azure does not list `max_tokens` for this model |
     | `endpoint` | `https://openrouter.ai/api/v1/chat/completions` | The same |
     | `reasoning` | `off` | `off` for a model that reasons unless told otherwise: its steps would be paid for and fail. Leave the field out for a model that cannot reason, or no host takes the request |
     | `maxOutputTokensPerStep` | `128000` | The most output that the host accepts |
     | `maxInputTokensPerStep` | `922000` | The most input that the host accepts: its `max_prompt_tokens`, or its context length where it names none |
     | `inputMicrousdPerMillionTokens` | `"250000"` | The highest price of input, raised prices and writing to the cache included |
     | `outputMicrousdPerMillionTokens` | `"750000"` | The highest price of output |
     | `cachedInputMicrousdPerMillionTokens` | `"20000"` | The highest price of cached input |

     The values are those of [its hosts](https://openrouter.ai/api/v1/models/openai/gpt-6-luna/endpoints) on 2027-01-01. Above 272,000 input tokens this model costs USD 0.20 for input, 0.25 for writing to the cache, 0.02 for cached input and 0.75 for output, each per million tokens; below, 0.10, 0.125, 0.01 and 0.50. The fields hold the raised prices, because they decide how much is held for a call, and a lower `maxInputTokensPerStep` would not refuse a longer message, only hold too little for it. What the supplier reports is what is charged. Where it reports tokens but no cost, the call is booked at these prices, for a short one up to 2.5 times its real cost; where it reports neither, all that was held is booked. Either stays until [the costs are corrected](#corrections-and-discarded-pictures). One call holds up to USD 0.33, of which 0.096 is for the output, and a call that does not fit in what is left of its amount in `capMicrousd` is refused, so set each amount well above that.

     The model takes no temperature and no `top_p`; its verbosity is left to the supplier's default. [OpenAI](https://developers.openai.com/api/docs/deprecations) has announced no date on which it ends.
   - `.env.play.provider`: one line, `MODELS_API_KEY=<openrouter-key>`. Only the Worker receives it.

2. Give your signed-up account a Usage account and a live allowance in USD, with `<email>` its address:

   ```sh
   pnpm dev:play provision-live <email> <usd>
   ```

   It creates your Usage account if you have none and sets your live allowance to the amount (and gives your scripted allowance once step 4 has run). The allowance is all that permits live spending. Without an amount it leaves the live allowance as it is; [local Admin](local-admin.md) changes it too. Rerunning it is safe.

3. Restart `pnpm dev`. Restart it again whenever you change the route or provider file.

### Corrections and discarded pictures

In a release two jobs correct estimated costs and delete discarded pictures. Development has no such jobs, so neither happens by itself. To do either by hand, build the Worker and run `node apps/worker/dist/reconcile-costs.entry.js` or `node apps/worker/dist/clear-pictures.entry.js` with the settings of the development Worker ([WRK-99](../../apps/worker/REQUIREMENTS.md#commands) names them). Each makes one pass and exits. `node apps/worker/dist/erase-accounts.entry.js`, with the database settings alone, makes the release's third run: it deletes for good what belongs to every account closed more than 30 days ago.

### Inspection panels (optional)

The panels beside a story show what the Storyteller did. They are for local development only and apply to stories started with inspection on.

1. Signed in, open `http://127.0.0.1:<web-port>/api/me` and copy your `id`.
2. Add the line `OFFSCREEN_DEV_WORKBENCH=1` to `.env.web`.
3. Add the line `DEV_INSPECTORS=<id>` to `.env.api` (several IDs separated by commas, no spaces).
4. Restart `pnpm dev`.
5. Start a new story with **Inspect (developer)** ticked.

To turn the panels off, remove both lines and restart. Only these files turn them on; the launcher ignores your shell.

## Result

- A story started with **Scripted run (developer)** ticked opens and the scripted text arrives, with progress shown while it writes.
- With a live route and a live allowance, a story started with the box unticked is written by the live model and its cost is charged to your Usage account.
- With inspection on, a story started with **Inspect (developer)** ticked shows the panels.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `pnpm dev` or `dev:play` says a service is not running healthy | Redis, Temporal or object storage is stopped | `pnpm dev:service <service> up` for the named service |
| `prepare` refuses a port | The Worker health port collides with another port of the checkout | Choose another port |
| Redis is refused as inconsistent | It was set up before the hint channels existed | `pnpm dev:service redis stop`, remove its container, delete `.env.redis.ports`, `.env.redis.probe`, `.env.redis.runtime` and `.offscreen-dev-runtime/redis`, then set it up again; the cache holds no data |
| Writing is paused | Spending is frozen for the account or the platform | Unfreeze it in [local Admin](local-admin.md) |
| A story cannot start: no allowance | The account has no allowance or has used it up in that mode, or a platform limit set earlier is full | Rerun `pnpm dev:play provision-scripted` (scripted); for live, raise the allowance with `provision-live` or in [local Admin](local-admin.md) |
| `provision-live` refuses | No signed-up user has that email, or the amount is not USD with at most six decimals | Sign up first, or correct the amount; it changes nothing when it refuses |
| Worker or Story Play edits have no effect | `pnpm dev` does not restart the Worker on edits | Restart `pnpm dev`; Ctrl-C lets the Worker finish its in-flight work first, a second Ctrl-C forces it |
| The launcher says the `api` or `web` configuration is invalid after adding an inspection line | The line is malformed, or `DEV_INSPECTORS` is set without story writing | Run `node infra/development/config.ts emit api >/dev/null` (or `emit web`) to see why; keep `>/dev/null`, the output contains secrets |
