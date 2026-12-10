# Trace agent work with Phoenix

**Guide.** Run this checkout's Phoenix trace viewer and send the Worker's agent metadata traces to it. **Reader:** a contributor whose checkout already [writes stories locally](story-play.md).

Phoenix is separate from the [observability group](development-observability.md): its own Compose project, credentials and commands, and `pnpm dev` never starts it. The service is described in [`infra/development/`](../../infra/development/README.md#optional-phoenix-service-obs-01) and [`compose.phoenix.yaml`](../../compose.phoenix.yaml). Only metadata is sent: no story text, prompts, tool input or output, or error bodies.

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

5. Restart `pnpm dev`. At Worker start the launcher checks Phoenix and gives the Worker alone the trace endpoint and key. Do not set `AGENT_TRACING_*` yourself.

6. Day to day, Phoenix takes `ps`, `logs`, `stop` and `restart` (`pnpm dev:service phoenix <command>`). Run them from one terminal at a time.

## Result

After a story step, Phoenix shows the Worker's Activity spans, each as its own trace grouped by attempt. Without a usable Phoenix the Worker prints `dev: agent tracing is off (Phoenix is not running or its configuration is invalid); starting without it` and runs untraced.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| Traces stop after `stop` or `restart` | Phoenix keeps its store in memory: stopping discards traces and the API keys created in the UI | Create a new system key, rewrite `.env.phoenix.ingest`, restart `pnpm dev` |
| Old traces are still there after 7 days | Retention is swept weekly, so a trace can stay for up to about 14 days while Phoenix runs | Expected |
| A command refuses | The launcher cannot prove the pair, network, image, ports or mounts are this checkout's | Keep your containers and networks; nothing is adopted or removed for you |
| `stop` stopped both members but then refused with `docker-command` | A transient Docker command failure during its follow-up check | Check with `ps` |
