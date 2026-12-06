# Legacy development slots | recovery reference

The Tilt and Kind development slots (`dev-N`, namespace `offscreen-dev-N`, context `kind-offscreen-dev`) are retired. This page exists for a workstation that still holds one. The current development route is [development.md](development.md). Technical context: [developer environments](../technical/platform/developer-environments.md).

## Retained recovery commands

Run from the worktree that owns the slot, after verifying the target.

| Command | Effect |
| --- | --- |
| `pnpm dev:legacy:status [--instance dev-N]` | Read-only status of the selected slot |
| `pnpm dev:legacy:stop [--instance dev-N]` | Parks only the selected owned slot: stops its own processes and scales its application Deployments to zero; identity, namespace, secrets, ports, tenants and images stay |

Nothing deletes legacy clusters, namespaces, tenants, volumes, images or registries. Removing them is a separate owner decision. Status is not proof that loaded code is current, and a stop must never target a foreign slot or namespace: confirm the exact owner before running it.

## Refused

- `dev-tilt.mjs up|new|reserve|attach`, and the root and `pnpm offscreen dev up|new|reserve|attach` routes that dispatch to it, exit 2 with a pointer to development.md.
- `tilt up` fails by design (`Tiltfile`).
- `dev-tilt.mjs agent-submit|agent-reconcile|agent-get` are retired. `parseDevCliArgs` rejects each with `agent-worker-retired` before reading any slot; they never reach a pod. The earlier "source-gated, not live-available" description of these commands was incorrect.
- The root scripts `dev:new`, `dev:reserve` and `dev:attach` no longer exist.

Other refused and exposed-but-unsupported routes are grouped in [infra/README.md](../../infra/README.md#recovery-only-navigation).

## Former runbook

The full former operating text (admission etiquette, ownership and lease model, parking details and agent-worker procedures) is at [the planning-base revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/docs/runbooks/dev-worktree-stacks.md). Treat it as history, not as current instruction.
