# AGF-04 | Serial tasks (PROPOSED)

**Dispatch prerequisites:** AGF-02 joined, readiness review and a commission. Writes only under `packages/ai/agents/`. Read [SOURCE-MAP](SOURCE-MAP.md), AGT §6/§6a/§7, the amendment, and record §2.4 (cancellation) and §3.2.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 limits and outcome | `src/turn/{limits,outcome}.ts`, `test/unit/turn-core.test.mjs` (limits and outcome section) | `pnpm --filter @offscreen/agents build && pnpm --filter @offscreen/agents test` |
| T02 run loop | `src/turn/run-turn.ts`, `test/fixtures/scripted-ports.mjs`, tests (loop section) | same |
| T03 barrel, docs and gate | `src/turn/index.ts`, `README.md` | Parent: `build`, `typecheck`, `test`, `turn-closure`, module graph, scope diff |

## T01: limits and outcome

- Invalid, non-finite or negative limits are refused before any port call.
- Outcome priority is cancellation or deadline first, then the first sticky fault. Later text never overwrites a fault.
- `completed` requires no unresolved effect and positive cleanup.

## T02: run loop

All cases use scripted ports and assert exact port-call counts.

**Basic routes:**

- Research: two serial reads, then a text answer.
- Editing: read, then edit, then answer, with one effect ID.
- **Stale recovery:** `recoverable` `stale-revision`, then a re-read, then an edit at `r2` → one commit. The `error-json` result is in the committed group.
- An early answer in 1 step.

**Batch and attempt rules:**

- Three proposals per step (fixture maximum 2) → whole batch refused, zero `invokeTool` calls.
- `load_skill_v1` plus a dependent `read_skill_resource_v1` in the same batch → zero calls (F10).
- Duplicate or unknown or hidden name, or a same-batch selector plus a hidden call → zero calls.
- Attempts reserved for the whole batch are not refunded after a `denied` sibling.

**Structured terminal:**

- Soft wrap-up into the final-only step, with no tools offered.
- Under `terminal: 'object'`, a text stop goes to the final-only step, which yields the object.
- A final-only proposal → refused.
- Hard exhaustion → no further `generateStep`.

**Sticky stops:**

- `unknown` tool → stop, with the recovery reference retained and no further generation.
- `denied` → stop.

**Cancellation (record §2.4 rule):**

- `isCancelled` true before step 2 → no further calls, outcome `cancelled`.
- A `cancelled` tool result with effect `applied` → `cancelled`, with the effect retained.
- Cancellation observed before a late answer → `cancelled`.

**Ports and limits:**

- An unexpected port throw → `failed` (generation) or `unknown` (tool).
- `now` past the deadline → `limit-reached`/`deadline`, with no send.
- An exposure-selection result changes only the next step's `exposure`.

**Fixed scenario.** Record one fixed scripted research scenario and its exact outcome object. AGF-06 D2 reuses it.

## T03: barrel and docs

The README lists `runTurn` and the outcome codes, and states that all numeric limits are fixture limits.
