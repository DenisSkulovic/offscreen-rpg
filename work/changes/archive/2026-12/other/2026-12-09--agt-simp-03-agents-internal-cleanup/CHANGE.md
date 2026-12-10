# AGT-SIMP-03 | Final Agents internal cleanup

**State: Done at source scope (2026-12-10).** Independent built-result review ACCEPT of `3bf7ca7fb` ([review](REVIEW.md)); squash-joined to `main` at `PENDING-SHA`. Closes the initial Agents renewal at source scope; not operationally qualified or deployed.
**Kind:** implementation that narrows the public surface and removes unused machinery. Behavior, guarantees and accepted requirements are unchanged.
**Authority:** coordinator commission "AGT-SIMP-03 | Final Agents internal cleanup", following the landed A01 (`0b28ead2c`) and A02 (`350567978`). Requirements: [Agents requirements](../../../../../../packages/ai/agents/REQUIREMENTS.md).
**Integration target:** `main`, squash join.

## Baseline

| Ref                                    | SHA                                                                                                                                                                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planner-inspected base and branch base | `d332844823a96e523e76d755a2adc92ea528e52a` (`origin/main`)                                                                                                                                                                                                                                        |
| Candidate base after refresh           | `446682d09` (`origin/main`: ENT-SIMP-01 touched Story Play's `usage.ts`; MONO-KNIP-01 made Knip blocking for non-inherited workspaces). Reran on `7df85a5f3`: Story Play typecheck and unit 417/417, Agents 132/132, Models typecheck and agent-turn 44/44. `check:structure` PASS on `446682d09` |
| Worktree / branch                      | `/home/dskul/projects/offscreen-rpg-agt-simp-03` · `change/agt-simp-03-agents-internal-cleanup`                                                                                                                                                                                                   |

## T01. Public surface

The consumer census covered every tracked file outside `packages/ai/agents/src` (Story Play, Models, the delegation design specimen, docs excluded).

- **Removed from `./turn`:** `validateExecutionDefinition`, `DEFINITION_CAPS`, `TOOL_NAME_PATTERN`, `resolveTurnLimits`, `createOutcomeRecorder`, `TURN_CODE_STATE`, `WRAP_UP_INSTRUCTION` and `buildToolResultMessage`. Also removed are the types tied only to them or to the recorder: `DefinitionValidation`, `LimitsResolution`, `OutcomeRecorder`, `TurnIdentity` and `AcceptedAnswer`.
- **Removed from `./composition`:** `describeTool`, `createLocalToolInvoker` and `AUTHORITY_DENIED_MARKER`.
- **Now module-private:** `describeTool`, `TOOL_NAME_PATTERN`, `WRAP_UP_INSTRUCTION` and `AUTHORITY_DENIED_MARKER`.
  - The authority contract is the global symbol `Symbol.for('offscreen.authority-denied')`, which Stories already sets by name.
  - The Agents tests now use that symbol directly, so they exercise the real cross-package contract.
- **Kept in their own modules for internal use and Agents' tests:** the other helpers. The tests import them from `dist/`.
- **Story Play:**
  - `WRITER_TOOL_VERSION` and `WRITER_TERMINAL` are no longer exported from `writing/compose.ts`. Their values are unchanged.
  - `composition-digest.test.ts` gets its descriptors through the public `composeAgent`, no longer through `describeTool`.
- **Retained:**
  - the types used by consumers;
  - the types that appear in public signatures: `AdmittedTurn`, `ComposeInput`, `CompositionResult`, the invocation and workspace option types, `ContextResult` and `TurnCode`/`TurnState`;
  - `fixtureTurnLimits`, which Models' fixtures use;
  - all three terminal kinds.

## T02. Raw-text invocation path removed

- **Census:**
  - No production code calls `LocalToolBinding.invokeText`. The only callers were Story Play's forwarding wrappers and the Agents tests.
  - The generation port supplies parsed `JSONValue` inputs (`StepObservation` proposals → `TurnPorts.invokeTool`).
  - The Agents requirements contain no rule asking Agents to accept raw JSON text. Their custody rule concerns raw-input _identity_, which the Mastra binding derives from the structured input by canonical JSON.
- **Removed:**
  - `invokeText` from the `LocalToolBinding` interface, `bindLocalTool` and `bindMastraTool`;
  - the `parseJsonText` helper;
  - the `assertNoDuplicateKeys` scanner;
  - the `invokeText` forwarders in Story Play's `writing/tools/file-reads.ts` and `file-writes.ts`. `file-reads.ts` folds its one-caller `run` helper into `invoke`.
- **Retained unchanged:**
  - `prevalidateRaw`: cancellation, unsafe keys (`__proto__`, `prototype`, `constructor`, symbols, depth) and input byte bounds;
  - strict-object schemas;
  - Mastra's native defaults with unknown-key refusal;
  - custody;
  - effect classification;
  - all provider-boundary validation elsewhere.
- **Tests:** only the raw-text assertions were removed (duplicate key, not-JSON, the doubled text bound, and the text/invoke equivalence). The settlement test for a thrown mutator now uses `invoke`.

## T03. Correctness and readability

- **Own-name lookup in `composeAgent`.**
  - **Before:** `toolsFor` read `invoker.definitions[name]` from a plain object, so `constructor` or `toString` returned an inherited function and no refusal.
  - **After:** the composed bindings look tools up in a `Map` of admitted bindings, so an inherited name is refused by both `toolsFor` and `invoke`.
  - This lookup replaces the one-caller `createLocalToolInvoker`. Its duplicate check repeated `composeAgent`'s collision refusal.
  - **Witness:** `composition.test.mjs`, for `constructor`, `toString` and `__proto__`.
- **Unsafe names.**
  - Definition validation now refuses the tool names `constructor` and `prototype` in descriptors and in a tool terminal, with `malformed`. `__proto__` already fails the name pattern.
  - `bindLocalTool` continues to refuse all three.
  - **Witness:** `composition.test.mjs`.
- **One attempt counter.** `runTurn` kept a local `attempts` that changed only together with `recorder.reserveAttempts`. It now reads `recorder.toolAttempts`, the authoritative count. Execution order and results are unchanged.
- **Mixed submission.** The duplicated adjacent `if (mixed)` blocks are now one block.
- **Quarantine.**
  - In `runTurn`, `quarantine()` was only ever called together with `unresolvedEffect()`, and `finish` checked unresolved effects first, so `cleanup-unconfirmed` could never be produced.
  - **Removed:** the private `quarantined` flag, `OutcomeRecorder.quarantine()`, and the `cleanup-unconfirmed` code with its table entry.
  - **Unchanged:** `cleanup` is still `quarantined` exactly when an effect is unresolved. Completion still requires no unresolved effect.
  - The settled-lifecycle requirement is carried and proved by the unresolved-effect path: `turn-core.test.mjs` covers both the recorder unit and the end-to-end `unknown` tool outcome, which reports `unknown-effect` with `quarantined`.
  - No new outcome protocol is introduced. Models' own `cleanup-unconfirmed` lane code is a separate type and is untouched.
- **Closure test.** `turn-closure.test.mjs` now forbids `composition/compose.js`, `composition/index.js` and `tools/`, rather than the deleted modules.

## T04. Proof

Fingerprints and values are unchanged:

- No native tool descriptor, tool version, policy value or `LEGACY_IDENTITY` constant changed.
- Story Play's current and legacy composition-integrity witnesses pass unmodified, apart from how `alteredTool` derives a descriptor.

| Check                                                                                            | Result                                                                                                                            |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Agents clean build (`rm -rf dist`), typecheck                                                    | PASS                                                                                                                              |
| Agents unit                                                                                      | 132/132                                                                                                                           |
| Story Play typecheck (source and tests), unit (includes `composition-digest.test.ts`)            | PASS, 417/417                                                                                                                     |
| Models typecheck, unit, `test:agent-turn`                                                        | PASS, 113/113, 44/44                                                                                                              |
| Models specimen typechecks (`tsconfig.agent-turn-test.json`, `tsconfig.agent-durable-test.json`) | One inherited `StepRequest` `exactOptionalPropertyTypes` error each, at call sites unchanged from `main` (recorded in AGT-A01-01) |
| Delegation specimen `nested-turn.test.mjs`                                                       | 13/13                                                                                                                             |
| `pnpm check:structure`                                                                           | PASS against `d33284482`. `--prune` retired one complexity and two function-length suppressions in `local-tool.ts`.               |
| Durable Story Play, admission integrations, native delegation                                    | NOT RUN (no change to SQL, Workflow commands or the native probe)                                                                 |

Remaining Knip leads are non-blocking type exports that describe public signatures. `DEFINITION_CAPS` and `TURN_CODE_STATE` remain module exports used only by Agents' tests.

**Net production code** (TypeScript-scanner code lines, comments and blanks excluded):

| Package                   | Before | After | Change                     |
| ------------------------- | ------ | ----- | -------------------------- |
| Agents `src`              | 2,724  | 2,553 | −171 (physical lines −172) |
| Story Play, changed files | 451    | 446   | −5                         |
| **Total**                 |        |       | **−176**                   |

Tests: +85/−86 lines, including one new 18-line fixture (`test/fixtures/invoker.mjs`, which composes bindings through `composeAgent`).

## Compatibility

- **Workflow replay.**
  - `runTurn` issues the same port calls in the same order with the same inputs and results.
  - The removed code was never emitted, so no recorded history contains it.
  - A Worker build change is still governed by Story Play's pinned deployment.
- **Persisted data.** No schema, row or digest changes.
- **Removed tool names.** Refusing `constructor` and `prototype` affects no existing tool: the writer, Mastra and fixture tools use other names.
- **Removed API.** `invokeText` and the removed exports had no consumer outside the package.

## Unchanged obligations

- **Cumulative token accounting** is not enforced. The owner is undecided.
- **Durable tool-effect custody** is incomplete: effective input, raw-input digest, and intent for `unknown` outcomes.
- **Context/outcome classification:** a context refusal after tools ran maps to `invalid-proposal`, and `denied` groups several codes.

All three are recorded in the Agents README.

## Closure

- **Review:** ChatGPT, ACCEPT of `3bf7ca7fb`, no Critical or High findings. Closure corrections applied: the stale duplicate-key wording is removed from the `workspace-tools.test.mjs` test title; the Agents README records the initial renewal as complete at source scope, not operationally qualified; the unchanged obligations above are kept.
- **Reconciliation:** merged `main` `5719cd85b` (REQ-AUTH-01 policy and records only, no conflict).
- **Join:** squash to `main` at `PENDING-SHA`. Merged-tree evidence is in the join commit.
- **Not run:** durable Story Play, admission integrations, native delegation qualification. The Models specimen typecheck errors remain inherited. No further cleanup Change is commissioned.
