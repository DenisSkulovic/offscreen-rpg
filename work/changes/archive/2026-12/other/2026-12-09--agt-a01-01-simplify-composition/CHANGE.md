# AGT-A01-01 | Simplify agent composition

**State: DONE at source scope (2026-12-09).** Compact direct Change. [Review 01](REVIEW-01.md) asked for revisions (H01, H02, M01, M02, L01); all were addressed. [Focused confirmation](REVIEW-02.md): ACCEPT on `f2d905c18`. Squash-joined to `main` at `0b28ead2c60ff8aeb402c033a0a74b2f6ec1c175`. Not qualified or deployed.
**Kind:** implementation that removes retired machinery and establishes composition integrity.
**Authority:** owner-ratified A01 (2026-12-09), recorded in [Agents requirements](../../../../../../packages/ai/agents/REQUIREMENTS.md#required-behavior) and [agent-core](../../../../../../docs/technical/platform/agent-core.md); M06 in [DUR-D01](../../../../../designs/open/durable-agent-execution/README.md). Coordinator commission "AGT-A01-01 | Simplify agent composition".
**Integration target:** `main`, squash join after acceptance.

## Baseline

| Ref                       | SHA                                                                                                                                                                                       |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planner-inspected base    | `c359f5b92010e4893e3f38dfdd6b3d80ea34ffd1`                                                                                                                                                |
| Branch base after refresh | `cb095cf35` (`origin/main`, includes the reviewed `efa7264d2`)                                                                                                                            |
| First candidate           | `d8165502f1b3a06435ceea8850134f21c21cf7b9`                                                                                                                                                |
| Worktree / branch         | `/home/dskul/projects/offscreen-rpg-agt-a01` · `change/agt-a01-01-simplify-composition-r01` (the corrected candidate; `change/agt-a01-01-simplify-composition` keeps the first candidate) |
| Join base                 | `2516cd02c` (`origin/main`, includes USG-SIMP-02)                                                                                                                                         |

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
- the running identity: the pinned Mastra implementation (test-pinned to the installed `@mastra/core`), the actual descriptors, the terminal and the limits;
- the effective execution policy (`WRITER_RUNTIME`): `WRITER_POLICY`, `WRITER_EXECUTION`, the resolved context ceilings and `WORKSPACE_TOOLS_CONFIG`. These are referenced, not redeclared, so a changed bound refuses execution even when no version label changes (H01).

A legacy admission holds only if its old configuration digest matches exactly **and** the running identity equals values frozen from the reviewed baseline (H02). The identity is `{implementation, policy, tools, terminal, limits}`, hashed as canonical JSON with SHA-256, one value per purpose and skill presence. The legacy digest algorithm is unchanged. This path, with `compositionDigest`, goes once no pre-A01 admission can still bind, retry or open: every one is closed, sealed or no longer retryable.

The admission is verified:

- before a Run binds (`writing/attempts/bind.ts`, `manifest_mismatch` before the Usage bind, and again in the `bind` Activity);
- before a retry opens a new financial operation (`commands/retry.ts`, `retry_not_eligible`). Exact command replay precedes this check and does not depend on current configuration.
- at every writer lookup, cached or rebuilt, before `generateStep`, `invokeTool` or `seal` reaches a model or tool (`activities/create-activities.ts`). A mismatch is a known refusal with no effect (M01):
  - `bind` refuses with `manifest_mismatch`;
  - `generateStep` returns `refused` with `composition-mismatch`;
  - the tool Activities return `denied` with `composition-mismatch` and `effect: 'none'`, so the Workflow never holds the write as `unknown`.

  A failed capture read or writer construction still throws and keeps the conservative recovery path.

A rejected admission construction is evicted from the per-process cache, so the next admission builds again (L01).

`tool_version` for not-invoked tools still comes from each descriptor's version. Models specimens and the delegation specimen are migrated to `composeAgent` and `ExecutionDefinition`.

## Descriptor-history evidence

The writer's descriptors were regenerated at every commit that touched them, from `f0735c020` through `c359f5b92`. Every purpose and skill variant is byte-identical across that range. `0a8a33b4c` cannot be loaded, because the Storyteller `./schemas` subpath is unexported there. No materially different descriptors shared the `1.0.0` identity, so the stop condition was not met.

**The `0a8a33b4c` gap is closed by comparison (review H02).** It lies between the verified `f0735c020` and `f0380a07d`. From `f0735c020` to `0a8a33b4c`:

- no writer composition, tool, retrieval, policy or Agents source changed; the Story Play changes are admission, progress, reads, schemas and steps;
- the `@mastra/core` and `zod` pins are unchanged; the only workspace pin added is `@tanstack/react-query`.

Its writer therefore composes exactly what `f0735c020` does.

First-candidate tool fingerprints, kept as evidence. They are reproduced exactly from the baseline build:

| Purpose                  | No skills                                                          | With skills                                                        |
| ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| initialization           | `e909158b3a6c9cb63e2da0dce620fb8e61e22aea8b5fd6ca8c408e180cf6ecef` | `03e4a242372a851821ce92dea93dd3948b617389bc594d5d11f72932c5feec84` |
| opening and continuation | `1ef4fd6854fdb63b7ab2c642aa26f6b0d2f8a64176cce00d9cc24c07f2898f19` | `96a56e2ebe95bf17fb3e17ddcf83cbe56cdbe8ec240ba36bbeed3336c66dc3da` |

**Frozen legacy identities** (H01, H02). These were computed from a disposable worktree built at `c359f5b92`, using only that build's `composeWriter`, `WRITER_POLICY`, `WRITER_EXECUTION`, `CONTEXT_CAPS`, `WORKSPACE_TOOLS_CONFIG`, `MASTRA_TOOL_VERSION` (`@mastra/core@1.82.0`) and `canonicalIntentJson`. The worktree was then removed. None of those sources changed between `c359f5b92` and `cb095cf35`.

| Purpose                  | No skills                                                          | With skills                                                        |
| ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| initialization           | `0c28025d0803e5c4261701ff0c0838a345f915a68bf6efea0efebbb11dc31536` | `4914aa73db58f47a9907376f428bf3dc5a237d500e3ba449b6df319dbeab11f6` |
| opening and continuation | `dc0d81e4d4465e561f371755e81a823279e653dee83c1a60beb2bc1b8dd08047` | `8ef8b4627491c5986f80c755342ca2e6d726dc0fbdb3128af17ff360212e4ef6` |

The running code's identity equals these values for all six variants: the test "current and legacy admissions of the actual writer tools hold" passes. That check compares what runs now; it does not prove what ran at admission.

## Proof

| Check                                                                                                                                                                     | Result                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Agents typecheck, unit, on the merged tree                                                                                                                                | PASS, 132/132                                                                                                                               |
| Models typecheck; `test:agent-turn`, on the merged tree; `test:agent-durable` (local Temporal CLI), on the first candidate, with no Agents or Models source changed since | PASS; 44/44; 29/29                                                                                                                          |
| Models `typecheck:agent-turn`, `typecheck:agent-durable`, on the merged tree                                                                                              | One inherited `maxOutputTokens` error each, at call sites unchanged from `main`                                                             |
| Delegation specimen `nested-turn.test.mjs`, on the merged tree; `native-nested/flow.ts` typecheck                                                                         | PASS 13/13; PASS                                                                                                                            |
| Story Play build, typecheck, unit, on the merged tree                                                                                                                     | PASS 417/417. The five `usage-binding` failures reported earlier were inherited and are repaired on `main` by USG-SIMP-02                   |
| Story Play admission, launch-admission, command-admission, attempt-control integration (disposable Postgres 18), on the merged tree                                       | PASS 15, 23, 28, 6                                                                                                                          |
| Story Play durable `attempt.integration`                                                                                                                                  | FAIL on the `c359f5b92` base (pre-existing, `execution_mode_unavailable`); not rerun on the merged tree; NOT RUN for this Change, see below |
| `pnpm check:structure` on the merged tree (after `--prune`, which drops only the deleted files' entries)                                                                  | PASS                                                                                                                                        |

The focused tests:

- `test/unit/composition-digest.test.ts`:
  - current and legacy admissions of the actual tools hold for all three purposes, with and without skills;
  - a changed schema, description, version, kind, terminal, skill presence, limit or order is refused under both digest forms;
  - so are another cap or route, another skill set, an invalid digest and no digest;
  - a valid legacy digest over changed tools is refused, which is the changed-baseline case.
- `test/unit/composition-digest.test.ts`, added for review 01:
  - **H01:** a changed actual bound refuses execution under both digest forms, with every version label unchanged. The bounds covered are the turn, a tool output size, the at-hand count, the step output tokens, the history bytes, the context step bytes and the workspace tool configuration.
  - **H02:** another tool implementation with unchanged descriptors is refused under both digest forms.
- `test/unit/execution-activities.test.ts`:
  - current and legacy admissions run;
  - an altered rebuilt definition, under either digest form, is refused through `bind` (`manifest_mismatch`), `generateStep` (`refused`) and `invokeTool` and `seal` (`denied`, `effect: 'none'`), with zero model dispatches and zero tool invocations;
  - a cached writer is refused once its admission no longer matches.
- `test/integration/admission.integration.ts`: a retry of an admission whose composition no longer holds is refused before any row, including `usage_operation`, is written.
- Existing tests cover new admission, automatic opening, explicit retry and exact replay.
- Agents `composition.test.mjs` covers duplicates and unauthorized exposure.

**NOT RUN:**

- **The durable Story Play suite.** On this base, `funded launch runs to a published opening on Temporal` is refused with `execution_mode_unavailable` at quote time. The quote selects no execution mode, so it defaults to `live`, but the test configures only scripted authority. The failing code (`quotes.ts`, the test) is unchanged from base.
- **The native delegation probe `specimens/native-nested/run.sh`.** It runs only in the primary checkout on `main`, and it pins blob hashes of `src/composition/manifest.ts` and the changed `turn/` files. Its safety pins are retained unchanged, so after this Change it stops at its own source check. Requalifying it belongs to the delegation owner.
- **Browser and native journeys.**

## Deployment compatibility (recorded; nothing deployed or mutated)

- **Coordinated API and Worker cutover.** The API writes new-form digests that only the new Worker verifies.
- **New Worker build ID.** The bound mission no longer carries a manifest, so Runs pinned to the old build must drain on it.
- **Old-build automatic openings.** A Run still on the old build writes old-form digests; the new build accepts them through the legacy path only while its running identity equals the frozen baseline.
- **Legacy-path limit.** The legacy path proves the running identity equals the reviewed baseline, not that it equals what the admission originally ran. That is the strongest check possible without the original descriptors.
- **Legacy-path removal.** Remove it, with `compositionDigest`, once no pre-A01 admission can still bind, retry or open.

## Net retained production code

Code lines (TypeScript scanner, comments and blank lines excluded) in changed `src` files, measured against `cb095cf35`. These files are identical at `c359f5b92`.

| Package    | Before | After | Change |
| ---------- | -----: | ----: | -----: |
| Agents     |  1,357 | 1,107 |   −250 |
| Story Play |  2,265 | 2,534 |   +269 |
| **Total**  |  3,622 | 3,641 |    +19 |

The Agents package total is now 2,730 code lines, down from 2,980. Story Play's growth is the composition integrity itself. The review-01 corrections add 46 of these lines: the effective policy and implementation identity, the no-effect refusals and the cache eviction.

| Item                                                                      | Change |
| ------------------------------------------------------------------------- | -----: |
| Current digest, runtime identity, legacy path and frozen identities       |   +122 |
| Inert admission construction                                              |    +74 |
| Per-lookup verification and no-effect refusals                            |    +48 |
| Retry check                                                               |    +19 |
| Capture read and digest wiring (`run-command`, `execution-state`, `bind`) |     +6 |

## Remaining

- **Retry quote gap (M02).** Recorded for Story Play's owner in the package README's known issues. The retry offer in status and quote (`commands/quotes.ts`) does not check composition integrity, so a retry can be offered that admission then refuses before any operation opens. No UI work is in this Change.
- **Native delegation probe.** `run.sh` safety pins are retained and now stop the probe; requalification belongs to the agent-delegation owner.
- **Pre-existing durable test failure.** The durable Story Play `attempt.integration` execution-mode failure (owner: Story Play).
- **Stale design wording.** Design drafts and committee records still describe `assembleAgent`/`AgentManifest` as history, and `agent-delegation` E1 documents describe the manifest.
- **Out of scope:** cumulative token accounting and tool-effect custody.
