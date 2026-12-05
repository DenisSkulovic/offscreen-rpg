# E1-A | Source acceptance receipt (for the owner)

**Candidate:** `implementation/agent-foundation` at `b90113c8a` (pushed). Includes AGF-00 to AGF-05 and AGF-05-R01. Not joined to `main`. Final Wave III base `68235c758`.

**Claim.** E1-A source/offline: one in-process agent turn runs through assembly, skills, the turn core, the private proposal lane and the pinned OpenRouter adapter, with a contract-faithful modeled port. This is not funded, durable, Temporal, provider or streaming evidence.

| Evidence | Result (cold build, exact head) |
| --- | --- |
| Joint turn proof, no stripping | `test:agent-turn` 48/48 under `unshare --net` / `env -i` |
| Agents | 91/91 (turn-closure included) |
| Models | unit 120/120, `test:proposal` 26/26, `test:generation` 31/31, `test:openrouter` 15/15 |
| Legacy retirement (AGF-00) | `@offscreen/agents` root and `./workflow`, `@offscreen/models` and its dist: `ERR_PACKAGE_PATH_NOT_EXPORTED`; `./turn`, `./composition` resolve |
| Root `pnpm build` / `typecheck` | 16/16 and 25/25 (measured at AGF-00 close; unchanged files since except Agents/Models) |
| providerOptions correction (R01) | exact `{openrouter:{reasoning_details:[]}}` preserved byte-identical on assistant tool calls; other provider state, nonempty details, reasoning parts refused after settlement, before effects and next dispatch; one focused impact review JOIN WITH RECORDED FINDINGS, no Critical/High |

**Module graph (not PASS).** `pnpm repo:module-graph` exits 1 on both `main` (`6baeaef24`) and this head with the identical two errors (`forbidden-sql-free-closure`, `@offscreen/web` reaches `@offscreen/authn`) plus `unresolved-relative` warnings in `scripts/repo-tools`. The only differences are counts from the retired `storyteller-developer` package (one fewer package, edge and warning). Wave IV introduces no violation; the failure is entirely inherited. The indispensable "no new violation" gate is therefore established as **no regression**, not as a passing graph.

**Not established.** Funded usage/cost custody, lost-ACK readback and real-port atomicity (C01/H02/AGF-06); streaming and reasoning models (typed refusal); real provider; durable Workflow (E1-B). The adapter 3.1.0 does not send the empty part-level marker, so the preserved marker is wire-neutral.

**Owner decision requested:** accept E1-A at source scope, or name what is missing.
