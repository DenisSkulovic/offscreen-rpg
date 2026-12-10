# INFRA-E2-A | Truthful operational entrance pages

**State:** Done at source scope (documentation only), 2026-12-06. Commissioned in Claude Code (owner, against `0b05212e5`); built on `implementation/application-deployment` from `b00ebb9ed`; independent diff review found one High (Worker paragraph), corrected with the Mediums and Lows in `5f6210895`; native proof NOT RUN and not assigned. Documentation kind, DOC profile. Planning base `main` `3a23a33037b8d5906a6ca857305ff316bca10c31`. [Group](../2026-12-10--infra-d01-operational-ownership/implementation/EPIC.md) · [Tasks](SUBTASKS.md).

## Outcome

A reader who opens any entrance page learns the current routes: host development through [development.md](../../../../../docs/runbooks/development.md), and dedicated Kind deployment testing through [infra/clusters/README.md](../../../../../infra/clusters/README.md) and [deployment-testing.md](../../../../../docs/runbooks/deployment-testing.md). Legacy dev/release Kind material appears only as recovery navigation. Each recovery section sorts commands into four groups: read-only, owned stop, refused, and exposed but not supported. Old procedures stay reachable through SHA-bound GitHub links, not live text.

## Authority

[E2 §9 A paragraph](../2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#ratified-ab1-scope-owner-d1-at-5c717fa72) (page list, DEV conditions), [§7 outline and table](../2026-12-10--infra-d01-operational-ownership/E2-OPERATIONAL-OWNERSHIP.md#7-priority-findings-and-documentation-reconciliation), owner ratification at `5c717fa722b0f1c2d85061176409fb16c293b104`. A changes navigation and status claims only. It changes no accepted guarantee or intended capability.

## Scope

Write only the eight pages in [TASKS](SUBTASKS.md). Old-text links use `https://github.com/DenisSkulovic/offscreen-rpg/blob/3a23a33037b8d5906a6ca857305ff316bca10c31/<path>`. That is the planning base; recheck that the replaced text is unchanged at the executor base, otherwise use the executor base SHA.

**Decided boundaries**

- `infra/platform/temporal/README.md` L12 and `infra/platform/postgres/README.md` L13/L79 belong to **B1a**, not A. L12 lists `pnpm infra:plan` and `pnpm infra:up` as public entrypoints. L13 names `infra/environments/{dev,release}/platform.mjs`. L79 runs `platform-plan.test.mjs`, which B1a rewrites so it no longer covers PostgreSQL planning. All three describe code that B1a removes or changes, so they must change with that code.
- **DEV-authored, not edited by A:** in `docs/runbooks/development.md`, every section ("First time in a checkout", "Host identity", "Upgrading a checkout configured for the earlier DB-only shape", "Daily use", "Optional disposable Redis…", "Optional disposable Temporal dev server…", "Docker engine and bind-source identity…", "Failure rules", "Legacy Tilt slots"). In `docs/technical/platform/developer-environments.md`, L5–32 ("Ratified DEV-D01 E2…", "Ratified DEV-D01 E1…", "Current status"). `dev-worktree-stacks.md` and `local-development-platform.md` contain no host, Compose or launcher paragraph at the base: `grep -n "dev:setup\|dev\.sh\|Compose\|dev:service"` finds no hit in either.
- **DEV facts that A must keep true:** `dev:legacy:status` and `dev:legacy:stop` exist (`package.json` L18–19). `tilt up` fails (`Tiltfile`). `dev-tilt.mjs` refuses up, new, reserve and attach with exit 2 (L368–376). Nothing deletes legacy resources. DEV-D01-08 native matrix is partial: Redis stop exited 1, and watcher and credential-rewrite proof are incomplete. A adds no E2 operational instruction that DEV has not published.
- **Verified `agent-*` mapping:** `dev-worktree-stacks.md` L105–122 presents `dev-tilt.mjs agent-submit|agent-reconcile|agent-get` as source-gated. That claim is false. `parseDevCliArgs` (`tools/dev-environments/src/domain/dev-environment-session.mjs` L53–57, L135–136) rejects all three with `agent-worker-retired` before reading the slot. The rejection is tested in `tools/dev-environments/test/dev-v2-cli-startup.test.mjs` L528–535. A states that the commands are retired.

**Exclusions:** no source, test, CI, package or resource edit. No service runbook or proof-catalogue edit; those belong to B1a/B1b and the B2 groups. No `STATUS.md` or wiki rewrite. No new directory.

## Proof (source gate; no executable check assigned)

1. Command mapping: every command an edited page names resolves against `package.json` scripts, `offscreen.mjs` HELP, `infra-cli.mjs::buildInfraCliHelp` or `dev-tilt.mjs`, and is placed in the correct group.
2. `git grep -nE "infra:up|infra:plan|cluster start|platform (plan|up)|stack:up|dev:new|dev:reserve|dev:attach|dev/platform\.mjs|release/platform\.mjs|render\.mjs" -- <eight pages>` returns hits only inside a recovery or history section, or a SHA link.
3. `pnpm wiki:health` (or the repository link checker) shows no new broken links or anchors on the edited pages.
4. Independent diff review checks normative meaning and the DEV boundary.

Known baseline failure: `scripts/repo-tools/infra-layout.test.mjs` "infra ownership atlas links resolve" already fails on the absent `INF-PARALLEL.md` and `INF-MOVE-MAP.json` (removed in `401316275`). The `infra/README.md` rewrite leaves that result unchanged. A does not repair the test.

## planned-impact.v1

| Plane | Disposition |
|---|---|
| Product | unchanged; no product promise is touched |
| Technical | changed: `developer-environments.md` (L57 sentence, "Source and operating owners") and `deployment-and-compatibility.md` ("Current deployment boundary", "Environment execution", "Application workloads and images") correct current-state claims; the ratified-target sections are unchanged |
| Code | unchanged; no executable change. Negative: no page says a removed or refused command works |
| Related | changed: `infra/README.md`, `docs/runbooks/{README,fresh-clone-bootstrap,dev-worktree-stacks,local-development-platform}.md`; inbound links to these paths are unchanged |

## Document shape | shape-ops.v1

| Operation | Path | Heading migration | Conservation |
|---|---|---|---|
| NO-OP | docs/runbooks/development.md | unchanged | DEV-authored host runbook; its stale native-status bullet under "Failure rules" goes to DEV residual C, not to an A edit |

**Reconciliation ledger** (links to old text use base `3a23a3303`; negative grep = proof item 2, every hit inside a recovery, retired or history note):

| Page | Delta | Negative grep |
|---|---|---|
| `infra/README.md` | rewritten to five parts; `## Recovery-only navigation` with four groups | hits only in Refused and Exposed bullets |
| `docs/runbooks/README.md` | development/deployment-testing rows; legacy pages reworded | none |
| `docs/runbooks/local-development-platform.md` | legacy recovery reference; `cluster start` trigger removed | `render.mjs` retired note |
| `docs/runbooks/dev-worktree-stacks.md` | compact legacy-slot recovery page; `agent-*` stated retired (`agent-worker-retired`) | refused-commands section |
| `docs/runbooks/fresh-clone-bootstrap.md` | §2-§5 replaced by links; legacy bootstrap via SHA link | none |
| `docs/technical/platform/developer-environments.md` | L54 sentence and owners list only; L5-32 untouched | DEV-owned L80 prose left unedited (DEV residual) |
| `docs/technical/platform/deployment-and-compatibility.md` | current boundary, environment execution and workloads sections | `render.mjs` retired note |
| `docs/runbooks/local-development.md` | two inbound links repointed to `development.md` (the removed `dev-worktree-stacks.md` anchor); coordinator correction outside the task list | none |

`pnpm wiki:health` baseline 481 issues; the edited pages add no new broken link or anchor after the repointing. Eight pages edited (the seven in TASKS plus `local-development.md`, whose prose was reconciled with the repointed links: L5, L7, L33); `development.md` is the DEV-owned NO-OP. Review corrections: `deployment-and-compatibility.md` Worker paragraph and planner sentence.
