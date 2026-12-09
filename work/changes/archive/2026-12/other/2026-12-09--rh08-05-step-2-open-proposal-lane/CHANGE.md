# RH08-05 | Retire the owner wrapper `openProposalLane` (step 2)

**State: DONE AT SOURCE SCOPE (Step 2 of RH08-05; RH08-05 overall is not complete).** Independent built-result review ACCEPT of candidate `3e75ab6c2`; squash-joined to `main` on the owner's authorization of 2026-12-09 (landed SHA below). Compact direct Change under the existing RH-MDL / RH08-05 ownership. Step 1 is accepted, joined (`d265810aa`) and closed; it is not reopened here.
**Kind:** implementation (retirement of superseded executable code).
**Baseline:** `origin/main` `e774388f8`. Branch `change/RH08-05-retire-open-proposal-lane`, worktree `../offscreen-rpg-rh08-05-s2`.
**Integration target:** `main`, standalone squash. **Landed SHA:** `3dbe7017c2489bf537ebf532ed404ae49cffc2f2` (candidate `3e75ab6c2`, branch head `ead844bda`; the squash tree equals the branch tree). Footprint of the join against the prior `main`: 19 files, +238 / −703 lines.

## Outcome

`openProposalLane` had no production caller. Story Play calls `stepOperation`; Usage and Story Play own opening, closing and the financial lifecycle of the operation. The wrapper and everything only it used are deleted. `stepOperation` and its step contract are unchanged. Ports the step uses are one interface, `StepOperationPorts`, instead of a `Pick` of a larger lane interface.

## Required contract, and who owns each part

The wrapper added open, close and a process-local guard around `stepOperation`. None of it is a product capability: each required guarantee has a production owner and proof that does not depend on the wrapper.

| Required guarantee                                                                        | Production owner                                                                                                                                                                                               | Proof (existing, not re-run here unless stated)                                                                                                                                         |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open once; the same task finds the same operation; a different payer or cap is refused    | Usage `openOperation` in launch admission                                                                                                                                                                      | Usage `custody.integration.ts` (`sameOperation`, two `conflict` cases, one operation row)                                                                                               |
| Never close while a send is unsettled; no money lost                                      | Usage `closeOperation` releases only reserved (never sent) tries and keeps authorized and uncertain attempts pending; Story Play `closeVerdict` then holds the attempt as `unsettled_attempt` until settlement | Usage `custody.integration.ts` (authorize first: `releasedAttempts: 0`, attempt stays `dispatch_committed`); Story Play `recovery.integration.ts` cases 1 and 4                         |
| No send after the operation is closed                                                     | Usage denies `authorizeDispatch` once closed (`operation_closed`); the lane maps a closed bind to `bind-closed` and sends nothing                                                                              | Usage `custody.integration.ts` (close first: reserved try released, authorize `denied`); `proposal-lane.test.mjs` "the recorded caps hold across steps, and a closed operation refuses" |
| Close refused or unknown is retried                                                       | Story Play `closeFinance` throws on `close_refused`; the Activity retries                                                                                                                                      | `attempts.test.ts` 342, `reconcile.test.ts` 289                                                                                                                                         |
| Execution identity and one attempt in flight                                              | Story Play supplies `logicalAttemptId`; `bindStep` is the atomic fence; the lane checks the executor tuple                                                                                                     | `proposal-lane.test.mjs` (incomplete executor, one in flight, duplicate id, other Run); `proposal-lane.test.ts`                                                                         |
| One physical send per authorized step; settlement before any failure return; sticky stops | `stepOperation` (unchanged)                                                                                                                                                                                    | `proposal-lane.test.mjs` 81 cases, `proposal-lane.test.ts` 26                                                                                                                           |

**The process-local in-flight wait.** `close()` awaited the steps this process had started before it closed the task. The guarantee behind it is "do not close over an unsettled send". A process-local `Set` cannot give that guarantee in production: the step and the close run in different Activities, on any Worker, and a Worker can die between send and settlement. The durable form is the one above: Usage never releases an authorized attempt, the close is held while an attempt is unsettled, and recovery settles it. The wrapper's wait would have protected only a single process that owns both.

## Deletion inventory

| Where                                          | Removed                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `execute-generation.ts` (1,276 → 1,058)        | `openProposalLane`; types `ProposalLaneOpen`, `ProposalLanePorts` (its `openTask`, `inspectTask`, `closeTask` ports), `OpenResult`, `TaskOutcome` (three variants), `TerminalReason`, `ObservationReason`; constant `NOT_SENT`; the owner's `closing`, counter and in-flight set. `StepOperationPorts` is now the interface itself.                                        |
| `execution/index.ts`                           | Exports `openProposalLane`, `ProposalLaneOpen`, `ProposalLanePorts`.                                                                                                                                                                                                                                                                                                       |
| Tests retired (subject was the wrapper)        | `proposal-lane.test.mjs`: owner close once; close retry once; open-result mapping; abort before open; close waits for in-flight steps. `agent-turn.test.ts`: duplicate owner; owner handle refuses a step.                                                                                                                                                                 |
| Tests converted (wrapper was only the vehicle) | `proposal-lane.test.mjs`: fresh port sets over one record; caps and closed refusal (rewritten, smaller). `proposal-lane.test.ts`: all steps call `stepOperation` through a three-line `step()` helper with a fresh attempt id per request. The incomplete-executor test keeps its step half.                                                                               |
| Fixtures                                       | `agent-turn/fixtures.ts`: `openTask`, `closeTask`, `existingOwner`, `opened`, `ProposalLaneOpen`; `runOne` calls `stepOperation` and records the owner's close. `proposal-lane.test.ts` and `proposal-lane.test.mjs` ports: `openTask`, `inspectTask`, `closeTask`.                                                                                                        |
| Kept on purpose                                | `durable/fixture-server.ts` keeps its own `openTask`, `inspectTask`, `closeTask` and `OpenResult` as the fixture's Usage client (the Temporal fixture's owner Activities open and close the modeled task through it). They are now declared there, not imported from the lane.                                                                                             |
| Docs rewritten in place                        | Models `CONTRACT.md` (section renamed "Guarded step", owner-lifecycle bullet, stale "66 cases" now 81, the abort-before-open sentence, exports), Models `README.md`, `packages/README.md`, `packages/ai/README.md`, `docs/technical/platform/inference.md`, `agent-core.md` (step wording). The Wave VII health record's RH08-05 row no longer says acceptance is pending. |

The no-caller claim was checked by search over `apps`, `packages`, `tools` and `scripts`: the only references were the Models tests and fixtures above. Usage's own `OpenResult` is a different type and is untouched.

## Proof

Provider-free, run on this branch after `pnpm build` of Models and Agents:

| Suite                                                              | Result                                            |
| ------------------------------------------------------------------ | ------------------------------------------------- |
| Models `typecheck`, `typecheck:proposal`, `typecheck:step-invoker` | clean                                             |
| Models unit (`pnpm test`)                                          | 114/114 (was 119; the five retired wrapper tests) |
| `test:proposal`                                                    | 26/26                                             |
| `test:step-invoker`                                                | 26/26                                             |
| `test:openrouter`                                                  | 15/15                                             |
| `test:agent-turn`                                                  | 44/44 (was 46; the two retired owner tests)       |
| `test:agent-durable` (Temporal CLI 1.10.1, loopback namespace)     | 29/29                                             |
| eslint, prettier on changed files                                  | clean                                             |

**Baseline failures, unchanged.** The typed fixture files (`agent-turn/fixtures.ts`, `durable/activities.ts`) were edited by this Change, but the established typecheck defect in each is the same error on the same call; only its line number moved. `typecheck:agent-turn` (`agent-turn/fixtures.ts` 558) and `typecheck:agent-durable` (`durable/activities.ts` 544) both report `LaneNativeRequest` not assignable to `StepRequest` (missing `maxOutputTokens`). They fail identically at `main`; this Change added no typecheck error and did not fix them.

**NOT RUN.** Usage and Story Play integration suites (`custody`, `recovery`, `step-custody`, `attempts`, `reconcile`): no Usage or Story Play source changed, and their evidence is cited as existing, not re-run. `lint:deps`, `knip`, the repository code-quality gate. No paid or live provider call.

## Footprint

| Item                                            | Before |      After |
| ----------------------------------------------- | -----: | ---------: |
| `execute-generation.ts`                         |  1,276 |      1,058 |
| `index.ts` value exports / type exports removed |  2 / – |      1 / 2 |
| `proposal-lane.test.mjs`                        |  1,515 |      1,311 |
| `proposal-lane.test.ts`                         |  1,196 |      1,165 |
| `agent-turn.test.ts`                            |    783 |        736 |
| `agent-turn/fixtures.ts`                        |  1,171 |      1,127 |
| `durable/fixture-server.ts`                     |  1,036 | 1,044 (+8) |

Source files and docs changed by the branch: +147 / −684 lines before this packet. The only growth is `fixture-server.ts` (+8: the fixture declares its own `OpenResult` and owner-port type instead of importing the lane's) and the owner-lifecycle bullet in `CONTRACT.md`. Concepts removed: one exported function, two exported types, a three-variant outcome union with two reason unions, an open result type, three ports, and per-owner closing state.

## Remaining limits

- The production owners are cited, not re-run (see NOT RUN). No claim is made beyond what those suites prove.
- Usage reserve after close (`operation_closed` at reserve) has no test that names it; the send is still blocked at authorize, which is proven both orders. Recorded here, not widened.
- The stall-bound values for `firstChunkMs` and `chunkMs`, and the three untested lane checks (`physical-cap`, `quantity-cap`, `policy-invalid`), remain separate open owner decisions. The `stepOperation` complexity investigation is separate successor work. Neither was started.
- RH08-05 overall stays open until those and the investigation are dispositioned.

## Built-result review (2026-12-09)

ChatGPT, independent, bound to candidate `3e75ab6c2cd86038c808bb342600ad16050dd276` against baseline `e774388f87f3fa1faa75f16c40f356666ce298bd`: **ACCEPT.** It verified the candidate comparison, the deletion inventory, the direct `stepOperation` test invocation shape and the complete `stepOperation` function body, which is identical between baseline and candidate. The retirement is accepted; the financial, ownership, closure, recovery and step-execution requirements remain with their production owners. No findings. Qualification limits stand as recorded above: the production owners' suites were not re-run, the two typed-fixture failures are baseline, and `lint:deps`, `knip` and the code-quality gate were not run. No qualification was repeated for the join (no drift on `main`).
