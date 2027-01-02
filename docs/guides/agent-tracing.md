# Trace agent work with Phoenix

**Type:** guide. **Task:** Run this checkout's Phoenix trace viewer and connect the Worker to it for agent metadata traces. **Reader:** a contributor whose checkout already [writes stories locally](story-play.md).

Phoenix is separate from the [observability group](development-observability.md): its own Compose project, credentials and commands, and `pnpm dev` never starts it. What the service guarantees is in its [requirements](../../infra/platform/observability/phoenix/REQUIREMENTS.md) (`OBP`). Of a story only metadata is sent: no story text, prompts, tool input or output, or error bodies. Only an evaluation run [may keep its text there](../system/privacy-and-data-lifecycle.md#invariants), which is not built.

## Prerequisites

- Story writing runs locally ([write stories locally](story-play.md)).
- `<phoenix-port>`: a free host port, different from the checkout's other ports.

## Steps

1. Set up Phoenix once per checkout. It writes `.env.phoenix.ports` and `.env.phoenix` (signing secret and initial admin password) and makes no Docker change:

   ```sh
   pnpm dev:service phoenix setup <phoenix-port>
   ```

2. Start it:

   ```sh
   pnpm dev:service phoenix up
   ```

   It starts Phoenix and its relay and waits up to 60 s for Phoenix to answer on the port.

3. Open `http://127.0.0.1:<phoenix-port>`, sign in as `admin@localhost` with `PHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD` from `.env.phoenix` (open it in an editor; do not paste it anywhere), set a new password when asked, and create a **system** API key in Settings.

4. Save the key in `.env.phoenix.ingest` in the checkout root, mode `0600`, as the only line `PHOENIX_API_KEY=<key>`.

5. Restart `pnpm dev`. At Worker start the launcher asks Phoenix whether it accepts the key, and only then gives the Worker alone the trace endpoint and key. Do not set `AGENT_TRACING_*` yourself.

6. Day to day, Phoenix takes `ps`, `logs`, `stop` and `restart` (`pnpm dev:service phoenix <command>`). `stop` and `restart` keep traces, the password and API keys.

## Result

Play a story step, in scripted or live mode. Once the attempt has ended, and up to five seconds later, open the project `storyhand-development` in Phoenix:

- **One trace for each ended attempt** ([what it holds](../../packages/domain/story-play/REQUIREMENTS.md#the-trace-of-an-ended-attempt)): `storyteller attempt`, and under it each `model call` and `tool call`, with its outcome, tokens, recorded cost and time. A failed attempt, and a call that failed or was refused, is marked as an error. An attempt that still runs is not there: follow it in the [observability group](development-observability.md#following-a-storyteller-attempt).
- **One story is one session.** Open **Sessions** and find the story by its id, which its `session.id` holds; it shows the attempts of every step. To find one attempt, filter the spans by `attributes['offscreen.story.attempt.id'] == '<attempt-id>'`. Both ids are in the Worker's record `story attempt ended`.
- **A child can lie slightly outside its parent.** The Worker's clock times the attempt and its tool calls, the database's times the model calls.
- **The cost to trust is `offscreen.usage.cost_microusd`,** in millionths of a dollar. Phoenix also shows a cost that it calculates from its own price list.

When tracing cannot work, the launcher prints one line naming why, for example `dev: agent tracing is off (Phoenix is not running); starting without it`, and the Worker runs untraced. Without `.env.phoenix.ingest` the launcher prints nothing. In both cases the Worker writes one record, `agent_tracing_off`.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `agent tracing is off (Phoenix refused the key …)` | The key in `.env.phoenix.ingest` was deleted or belongs to another Phoenix | Create a new system key, rewrite `.env.phoenix.ingest`, restart `pnpm dev` |
| `agent tracing is off (.env.phoenix.ingest is invalid)` | The file is not mode `0600` or holds more than the one `PHOENIX_API_KEY=<key>` line | Rewrite it as in step 4 |
| The Worker writes `agent_tracing_config_invalid` | `AGENT_TRACING_*` was set by hand, or `OTEL_EXPORTER_OTLP_HEADERS` is in the environment | Remove it and restart `pnpm dev` |
| The Worker writes `agent_tracing_shutdown_failed` when it stops | Phoenix stopped or refused the key meanwhile; attempts since then are lost | Start Phoenix, or renew the key, and restart `pnpm dev` |
| An attempt is missing, and the Worker wrote `agent_tracing_span_rejected` | Its trace held something that the vocabulary does not declare, and was dropped whole. Only the first such trace of a process is reported; later ones are dropped without a word | A defect of Story Play: report it |
| An attempt is missing, and its story was erased while it ran | The API ended it, and the API sends no traces | Expected |
| Old traces are still there after 7 days | Retention is swept weekly, so a trace can stay for up to about 14 days while Phoenix runs | Expected |
| A command refuses: `not confirmed as this checkout's` | A container of this checkout's Phoenix project was created from another directory | Remove that container yourself; nothing is adopted or removed for you |
| `up` says Phoenix did not answer | Phoenix is still starting, or failed | Check `pnpm dev:service phoenix logs`, then run `restart` |
