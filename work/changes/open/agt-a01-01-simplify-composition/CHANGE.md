# AGT-A01-01 | Simplify agent composition

**State: CANDIDATE, awaiting independent built-result review (2026-12-09).** Compact direct Change. Not joined, qualified or deployed.
**Kind:** implementation that removes retired machinery and establishes composition integrity.
**Authority:** owner-ratified A01 (2026-12-09), recorded in [Agents requirements](../../../../packages/ai/agents/REQUIREMENTS.md#required-behavior) and [agent-core](../../../../docs/technical/platform/agent-core.md); M06 in [DUR-D01](../../../designs/open/durable-agent-execution/README.md). Coordinator commission "AGT-A01-01 | Simplify agent composition".
**Integration target:** `main`, squash join after acceptance.

## Baseline

| Ref                               | SHA                                                                                     |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| Planner-inspected and branch base | `c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1`                                              |
| Worktree / branch                 | `/home/dskul/projects/offscreen-rpg-agt-a01` · `change/agt-a01-01-simplify-composition` |

**Custody, TEMPORAL-OPS-01.** `origin/change/temporal-ops-01-operator-visibility` (`336eb6d38`, 2026-12-08) is an owner-commissioned candidate awaiting independent review. It is unjoined, has no packet on `main` and its worktree is clean. It already conflicts with `main` in `activities/create-activities.ts`, `types.ts`, `workflows/attempt.workflow.ts`, `generate-step.ts` and READMEs, so it must be rebased in any case. This Change does not touch its branch or worktree. Whichever lands second rebases over the other; its owner keeps it. Detached and stale worktrees were left untouched.

## Outcome

**Agents.** An agent's execution definition is `{tools, terminal, limits}`: the authorized tool descriptors (name, contract version, read/write kind, SHA-256 descriptor digest over the native schema and description, descriptor bytes), the terminal and the ceilings. `TurnDefinition` adds the instructions and context caps. `composeAgent` builds the definition and the process-local bindings from versioned tools in declared order. It keeps:

- strict validation and its bounds;
- collision refusal;
- allowlist narrowing that never widens;
- the requirement that the terminal is an own write tool;
- bindings that refuse an unexposed tool before dispatch.

Removed:

- `src/composition/manifest.ts`: `AgentManifest`, `MANIFEST_FORMAT`, `MANIFEST_CAPS` and `validateManifest`;
- `assemble.ts`: attachments, contributions, skill references, `assembleAgent` and the model-policy field;
- `bindings.ts`: `resolveBindings` and manifest reconstruction;
- their tests (attachment mismatch, `resolveBindings` re-verification).

The A02 M01 plain copies of `overview` and `hostProcedures` are restored in `assemble-model-context.ts`.

**Story Play.** `writing/compose.ts` builds the writer's tools once, through `writerTools`. `writing/admission-tools.ts` runs those same factories over inert providers to give the definition an admission grants. That construction touches no database, provider or story resource, and any use of an inert dependency throws. Descriptors depend only on purpose and skill presence; the inert mount reports `readOnly: false`, because Mastra offers write tools only over a writable mount.

The one persistent owner stays `writing/composition-digest.ts` and the `composition_digest` column (64-hex SHA-256, no migration). A new admission's digest is domain-separated (`offscreen.story-play.writer-composition.v2`). It binds:

- the captured configuration, with skills sorted;
- the route and caps;
- the pinned Mastra implementation;
- the actual descriptors;
- the terminal and the limits.

A legacy admission holds only if its old configuration digest matches exactly **and** the running tools equal fixed fingerprints frozen from the reviewed baseline. The fingerprints are SHA-256 over the validated `{tools, terminal, limits}` JSON, one per purpose and skill presence, and are never computed from running code.

The admission is verified:

- before a Run binds (`writing/attempts/bind.ts`, `manifest_mismatch` before the Usage bind);
- before a retry opens a new financial operation (`commands/retry.ts`, `retry_not_eligible`). Exact command replay precedes this check and does not depend on current configuration.
- at every writer lookup, cached or rebuilt, before `generateStep`, `invokeTool` or `seal` reaches a model or tool (`activities/create-activities.ts`, `AuthorityDenied`).

`tool_version` for not-invoked tools still comes from each descriptor's version. Models specimens and the delegation specimen are migrated to `composeAgent` and `ExecutionDefinition`.

## Descriptor-history evidence

The writer's descriptors were regenerated at every commit that touched them, from `f0735c020` through `c359f5b92`. Every purpose and skill variant is byte-identical across that range. `0a8a33b4c` cannot be loaded, because the Storyteller `./schemas` subpath is unexported there. No materially different descriptors shared the `1.0.0` identity, so the stop condition was not met. Frozen fingerprints:

| Purpose                  | No skills                                                          | With skills                                                        |
| ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| initialization           | `e909158b3a6c9cb63e2da0dce620fb8e61e22aea8b5fd6ca8c408e180cf6ecef` | `03e4a242372a851821ce92dea93dd3948b617389bc594d5d11f72932c5feec84` |
| opening and continuation | `1ef4fd6854fdb63b7ab2c642aa26f6b0d2f8a64176cce00d9cc24c07f2898f19` | `96a56e2ebe95bf17fb3e17ddcf83cbe56cdbe8ec240ba36bbeed3336c66dc3da` |

The inert admission construction reproduces all six fingerprints exactly.

## Proof

| Check                                                                                                           | Result                                                              |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Agents build, typecheck, unit (`composition`, `turn-core`, `workspace-tools`, …)                                | PASS, 132/132                                                       |
| Models typecheck; `test:agent-turn`; `test:agent-durable` (local Temporal CLI)                                  | PASS; 44/44; 29/29                                                  |
| Models `typecheck:agent-turn`, `typecheck:agent-durable`                                                        | Only the known baseline `maxOutputTokens` error each                |
| Delegation specimen `nested-turn.test.mjs`; `native-nested/flow.ts` typecheck                                   | PASS 13/13; PASS                                                    |
| Story Play build, typecheck, unit                                                                               | 411/416; the 5 failures are the known baseline live-authority tests |
| Story Play admission, launch-admission, command-admission, attempt-control integration (disposable Postgres 18) | PASS 15, 23, 27, 6                                                  |
| Story Play durable `attempt.integration`                                                                        | FAIL, pre-existing; NOT RUN for this Change, see below              |
| `pnpm check:structure` (after `--prune`, which drops only the deleted files' entries)                           | PASS                                                                |

The focused tests:

- `test/unit/composition-digest.test.ts`:
  - current and legacy admissions of the actual tools hold for all three purposes, with and without skills;
  - a changed schema, description, version, kind, terminal, skill presence, limit or order is refused under both digest forms;
  - so are another cap or route, another skill set, an invalid digest and no digest;
  - a valid legacy digest over changed tools is refused, which is the changed-baseline case.
- `test/unit/execution-activities.test.ts`:
  - current and legacy admissions run;
  - an altered rebuilt definition is refused for `invokeTool` and `seal` with no invocation;
  - a cached writer is refused once its admission no longer matches.
- `test/integration/admission.integration.ts`: a retry of an admission whose composition no longer holds is refused before any row, including `usage_operation`, is written.
- Existing tests cover new admission, automatic opening, explicit retry and exact replay.
- Agents `composition.test.mjs` covers duplicates and unauthorized exposure.

**NOT RUN:**

- **The durable Story Play suite.** On this base, `funded launch runs to a published opening on Temporal` is refused with `execution_mode_unavailable` at quote time. The quote selects no execution mode, so it defaults to `live`, but the test configures only scripted authority. The failing code (`quotes.ts`, the test) is unchanged from base.
- **The native delegation probe `specimens/native-nested/run.sh`.** It runs only in the primary checkout on `main`, and it pins blob hashes of `src/composition/manifest.ts` and the changed `turn/` files. After this Change it stops at its own source check until a planner re-pins or retires that list.
- **Browser and native journeys.**

## Deployment compatibility (recorded; nothing deployed or mutated)

- **Coordinated API and Worker cutover.** The API writes new-form digests that only the new Worker verifies.
- **New Worker build ID.** The bound mission no longer carries a manifest, so Runs pinned to the old build must drain on it.
- **Old-build automatic openings.** A Run still on the old build writes old-form digests; the new build accepts them through the legacy path only while its tools equal the frozen baseline.
- **Legacy-path limit.** The legacy path proves the running tools equal the reviewed baseline, not that they equal the tools the admission originally ran. That is the strongest check possible without the original descriptors.

## Net retained production code

Code lines (TypeScript scanner, comments and blank lines excluded) in changed `src` files, measured against `c359f5b92`:

| Package    | Before | After | Change |
| ---------- | -----: | ----: | -----: |
| Agents     |  1,357 | 1,107 |   −250 |
| Story Play |  2,265 | 2,488 |   +223 |
| **Total**  |  3,622 | 3,595 |    −27 |

The Agents package total is now 2,730 code lines, down from 2,980. Story Play's growth is the composition integrity itself:

| Item                                                | Change |
| --------------------------------------------------- | -----: |
| Current digest, legacy path and frozen fingerprints |   +103 |
| Inert admission construction                        |    +67 |
| Per-lookup verification                             |    +28 |
| Retry check                                         |    +19 |

## Remaining

- **Retry quote gap.** The retry quote and offer status (`commands/quotes.ts`) does not yet reflect composition incompatibility. Only admission refuses, so an offer can be shown that admission then refuses.
- **Native delegation probe.** `run.sh` source pins are now stale (owner: agent-delegation planner).
- **Pre-existing durable test failure.** The durable Story Play `attempt.integration` execution-mode failure (owner: Story Play).
- **Stale design wording.** Design drafts and committee records still describe `assembleAgent`/`AgentManifest` as history, and `agent-delegation` E1 documents describe the manifest.
- **Out of scope:** cumulative token accounting and tool-effect custody.
