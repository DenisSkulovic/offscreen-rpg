# INFRA-E2-A | task queue

Base SHA: `3a23a33037b8d5906a6ca857305ff316bca10c31`; recheck each page at the executor base and stop if it changed in a section you edit.
Change state: planned, not commissioned. Contract owners: [CHANGE](CHANGE.md), E2 §7/§9.
Tasks: T01 → T02 → T03 → T04 → parent gate. Type DOCUMENT, depth PATCH. One writer. Run no command against Docker, Kind, kubectl or Helm.

Old-text link form: `https://github.com/DenisSkulovic/offscreen-rpg/blob/<SHA>/<path>`. The SHA is the base SHA unless CHANGE says otherwise.

## T01 | infra/README.md and runbook index | PLANNER-READY

May write: `infra/README.md`, `docs/runbooks/README.md`.

**infra/README.md**: replace the whole page, keeping its path and H1. Use the five-part [§7 outline](../../../../../designs/open/application-deployment/E2-OPERATIONAL-OWNERSHIP.md#7-priority-findings-and-documentation-reconciliation). Target about 4–6 KiB.
1. *Start here*: host development → `docs/runbooks/development.md`. Dedicated Kind testing → `infra/clusters/README.md`, `docs/runbooks/deployment-testing.md`. Both are native NOT RUN; see the evidence section.
2. *Read the current source*: one short table: `compose.yaml`, `compose.redis.yaml`, `compose.temporal.yaml`; `scripts/dev.sh` → `scripts/dev-actions.sh`; `infra/development/`; `infra/images/Dockerfile.{api,web}`; `infra/clusters/kind.yaml`; `infra/platform/postgres/{cluster.yaml,test-app-grants.sql,operator.pin}`; `infra/platform/gateway/{gateway.yaml,values.yaml,pins.yaml,vendor/}`; `infra/workloads/chart/` (Web/API Deployments and Services, HTTPRoute, migration Job). Give one consumer per row.
3. *Optional facilities*: Redis and Temporal dev services are source only (see development.md). S3 is held as DEV-D01-06 (C-G01). There is no Worker image or deployment (`apps/worker/README.md`). OBS export is off.
4. *Recovery-only navigation* (heading exactly `## Recovery-only navigation`). Four bullets, each stating that retained access grants no mutation permission:
   - **Read-only**: `pnpm offscreen status`, `offscreen cluster list|status`, `offscreen platform status <env>`, `pnpm infra:status --env <env>`, `offscreen release status`, `pnpm stack:status`, `pnpm dev:legacy:status`, `pnpm infra:verify --suite source|diagnostic`, `pnpm infra:render`.
   - **Owned stop, existing allowlists only**: `pnpm stack:down` (= `offscreen release down`), `pnpm dev:legacy:stop`. Nothing deletes clusters, volumes, images or data.
   - **Refused**: `stack.mjs up|reset` (exit 2; until B1b joins, a TTY run still starts the dashboard child and the CLI still probes before refusing, so write "legacy, refused", not "refused before any effect"), `offscreen release up`, `offscreen dev up|new|reserve|attach`, `tilt up`. `dev:new`, `dev:reserve` and `dev:attach` no longer exist.
   - **Exposed but not supported**: generic activation `pnpm infra:plan`, `pnpm infra:up`, `node infra/environments/infra-cli.mjs plan|up`, `offscreen cluster start`, `offscreen platform plan|up`, `node infra/environments/dev/platform.mjs`, `node infra/verification/provisioning.mjs`. Removal is scheduled in INFRA-E2-B1a; link its CHANGE.md with an infra/README-relative path. Component installers are also exposed but not supported: `infra:postgres ensure` / `offscreen postgres ensure`, `node infra/platform/<service>/install.mjs`, `infra/platform/*/install.sh`, `infra/clusters/kind/release/up.sh`, `tools/dev-environments/src/adapters/dev-{cluster,cnpg}-bootstrap-cli.mjs`, `pnpm infra:repair`. Those stay until their B2 groups.
   - Close with a link to the old page at the base SHA.
5. *Evidence*: DEV-D01-08 partial native receipt (`work/changes/archive/2026-12/other/2026-12-05--dev-d01-08-desktop-bind-identity/CHANGE.md`), INFRA-D01 E1 source-only register (`work/changes/archive/2026-12/application-deployment/REGISTER.md`), `STATUS.md`. Make no qualification claim.

**docs/runbooks/README.md**: in the first table, point "First workstation or normal local operation" to development.md and fresh-clone-bootstrap.md. Add a row "Deployment testing" → deployment-testing.md and infra/clusters/README.md. In the runbook table, reword the `dev-worktree-stacks.md` and `local-development-platform.md` questions to "legacy recovery only", and add development.md and deployment-testing.md rows. Leave the component runbook rows unchanged.

Stop if a command in bullet 4 resolves differently than listed at the executor base. Receipt: diff stat, the mapping table (command → source anchor → group).

## T02 | Legacy Kind and slot pages | PLANNER-READY

May write: `docs/runbooks/local-development-platform.md`, `docs/runbooks/dev-worktree-stacks.md`.

**local-development-platform.md** becomes "Legacy Kind platform | recovery reference". Keep the "Native inspection" paragraph. Keep the "Stopped nodes" paragraph, but reword its trigger from "`cluster start` reports STOPPED" to "`pnpm offscreen status` reports STOPPED" and drop "then retry". No command in that paragraph may refer to `cluster start`. Replace the walkthrough and the command table with a short read-only/owned-stop list that links `../../infra/README.md#recovery-only-navigation` for the full groups. Do not repeat the exposed-command list. Under "Platform CLI human output", keep only status JSON/`--human` behaviour. Replace "Workload chart defaults and local values overrides" with one paragraph: `infra/workloads/render.mjs`, the six-role profiles and `infra:render:workloads` are retired; the native chart is `infra/workloads/chart/`, checked by `pnpm workload:check`; old text at the SHA link. Remove every row for absent paths (`release/platform.mjs`, `render.mjs`, `dev:new|reserve|attach`, `stack:up`).

**dev-worktree-stacks.md** becomes a compact legacy-slot recovery page, about 2–3 KiB, keeping its H1 path:
- current route → development.md;
- retained `dev:legacy:status|stop` and what stop preserves;
- refused commands: up/new/reserve/attach, `tilt up`, and `agent-submit|agent-reconcile|agent-get`, which the parser refuses as `agent-worker-retired` (verified, see CHANGE);
- nothing deletes legacy resources;
- SHA link to the full former runbook for recovery detail.

Stop if `dev-tilt.mjs` or `parseDevCliArgs` behaviour differs from CHANGE at the executor base. Receipt: before/after headings and the agent-* verification.

## T03 | Fresh-clone bootstrap | PLANNER-READY

May write: `docs/runbooks/fresh-clone-bootstrap.md`.

Keep §1 (host check, `pnpm install --frozen-lockfile`); both still exist (`infra/host/`). Replace §2–§5 with:
- development → a link to `development.md#first-time-in-a-checkout`, not copied steps;
- deployment testing → deployment-testing.md and infra/clusters/README.md, separately authorized, native NOT RUN;
- one sentence saying the former Kind bootstrap (including the direct `infra-cli.mjs up|status` steps) is legacy, with a SHA link.

Replace "Failure and acceptance boundaries" and the two receipt sections with one paragraph linking the SHA version and `fresh-clone-bootstrap-acceptance.md`; Git keeps the receipts. Leave `fresh-clone-bootstrap-design-history.md` untouched. Receipt: headings before/after.

## T04 | Technical platform pages | PLANNER-READY

May write: `docs/technical/platform/developer-environments.md`, `docs/technical/platform/deployment-and-compatibility.md`.

**developer-environments.md**: edit only the L57 sentence ("Use the actual supported commands in…") and the "Source and operating owners" list (L99–104). Current commands → development.md. Slot material → legacy recovery in dev-worktree-stacks.md. `Tiltfile` and `infra/images/development/` → legacy, no longer "active desired state". Leave L5–32 byte-identical.

**deployment-and-compatibility.md**: keep "Ratified INFRA-D01 deployment target" and "Deployment sequencing and database compatibility" unchanged.
- In "Current deployment boundary", state the actual chart: Web/API Deployments and Services, one HTTPRoute, migration Job; no Worker or `game-authority` template; Worker dormant (`apps/worker/README.md`). Keep the source-vs-native distinction.
- In "Environment execution", rows: source-only work; host development (`dev:setup`, `dev:db`, `dev:migrate`, `dev`, `dev:stop`, `dev:service`); deployment testing (deployment-testing.md, separate authority); legacy recovery (link to infra/README recovery section); verification.
- In "Application workloads and images", replace the `render.mjs` and Tilt claims with the native chart and `infra/images/Dockerfile.{api,web}`.
- Keep the Worker WORKER-07D receipt paragraph as evidence.

Receipt: diff, list of sentences changed.

## Parent gate

Run the four [CHANGE proof](CHANGE.md#proof-source-gate-no-executable-check-assigned) items. Record the grep output and the link-check result. Pass to independent diff review; fill the reconciliation ledger.
