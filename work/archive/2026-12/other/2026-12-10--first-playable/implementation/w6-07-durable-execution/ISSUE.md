# W6-07 | Durable writer execution: steps, custody, Workflow and Worker host

**State: commissioned under the Wave VI group; releases are in the [group register](../EPIC.md#construction-state-and-dispatch-2026-12-07).** [Group](../EPIC.md). Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-07-durable-execution`. Dispatch only under the group commission; no paid call, shared namespace, deployment or Worker activation in a shared environment is authorized.

- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.

**Outcome.** An admitted Story Play attempt runs as one native Temporal Workflow over the ratified `runTurn`, on the generic `apps/worker` host, with every generation step's input, dispatch, result and charge held in PostgreSQL custody that survives crashes, lost acknowledgements, erasure and commit ambiguity. Provider-free: the scripted transport (D-4) drives every proof.

**Measurable postconditions:**

- A scripted launch reaches a published foundation, auto-admits the opening and publishes passage 1 with zero paid calls.
- Each DUR §12 construction case 1–3 and 6–16 passes on a local Temporal dev server and disposable PostgreSQL (cases 4 and 5, and the replay harness of 12, belong to [W6-07b](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--w6-07b-temporal-payload-codec/ISSUE.md); 17 to W6-05).
- The four owner-named cases pass: input erasure between T1 and T2, fresh dispatch authority, reserved-step recovery, ambiguous commit outcomes ([TASKS T02](SUBTASKS.md#t02--generation-step-custody--planner-ready)).

## Authority and baseline

- **Design:** [DUR §4–§9, §12](../../durable-agent-execution/E2-CANDIDATE.md#4-placement); [shared contracts §1.3, §3.2, §3.3, §4](../../CONVERGENCE.md#4-execution-evidence-and-retention); [LWP §8](../../live-writer-progress/E2-CANDIDATE.md) (preview sink, consumed only).
- **Rules:** [architecture boundaries](../../../../../../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod) (the worker owns hosting, never business work); [stack server, Temporal](../../../../../../../.agents/rules/stack-server.md#temporal-messaging-and-background-work).
- **Baseline:** latest main. WVW-07/08 and W6-04/05/07b source is joined. T01 and independent T02/T03 portions do not wait for the full W6-06 join; consume its exact committed interfaces at their real edges. Complete integration and migration retain the joined prerequisites. Source facts: [SOURCE-MAP](SOURCE-MAP.md).

## Predecessors (exact postconditions consumed)

| Predecessor             | Consumed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WVW-07                  | `fence`, read fence, `story_play_tool_effect`, `resolveWorkingEffect`, `putContent`, content reads (`content-erased`, `corrupt`, `busy`), `eraseContent`                                                                                                                                                                                                                                                                                                                                                                                                       |
| WVW-08                  | `composeWriterMission`, `runWriterTurn`, `sealProposal`, `publishGenerated`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| W6-04 Usage             | `financeTransaction`; the caller input types (`Quote`, `AttemptBinding`, `Observation`, `TrustedEvidenceSource`, `TrustedClose`) and `consumePermit`/`DispatchPermit`; tx-scoped `reserveAttempt`, `authorizeDispatch` (permit returned only after acknowledged COMMIT, none on `commitUnknown`), `releaseReserved` for one attempt, `observeAttempt` (step module only), `closeOperation`, `inspectOperation`, `publicationClearance`; write-once Run binding (`bindRun`)                                                                                     |
| W6-05 Models and Agents | production step adapter that consumes a permit on the exact wire bytes; `createTransport({kind})`; effect-id port; preview sink; Agents `notInvoked: effectKey[]`                                                                                                                                                                                                                                                                                                                                                                                              |
| W6-06                   | T02 financial binding and T03 binding consume committed `writerAdmissionPolicy`, `priceDigest`, `compositionDigest`, `storyPlayTrustedContext` and exact admission/attempt contract; T04/T05 auto-advance consumes `admitOpeningInTransaction`. T01 schema and independent custody helpers need no whole-Change join. T07 generation and actual runtime integration require joined W6-06. T0 and `admitOpeningInTransaction` open an operation envelope with the platform and account revisions and no reservation; the first physical reservation is T1 here. |
| W6-07b                  | `@offscreen/temporal-payloads`: codec chain `[encrypt, claim]`, `failureConverterPath`, key ring                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## Scope

- **Owned:** `packages/domain/story-play/src/{steps,attempts,reconcile,workflows,activities}/**` (including `src/steps/binding.ts`, the only place Story Play builds step-level Usage inputs, and `src/steps/settle.ts`, the only Story Play module allowed to import `observeAttempt`), `src/execution/start.ts`, `src/worker.ts`; `apps/worker/src/**`, `apps/worker/package.json`; one migration.
- **Migration:** `story_play_step` exactly as [§4.1](../../CONVERGENCE.md#41-records-story-play), plus `story_id`, `reason`, `physical_dispatch_key` (UNIQUE) and `usage_attempt_id` (UNIQUE); attempt columns `held_reason`, `failure_code`, `erasure_pending_at`, `deadline`.
- **Exports:** `./workflows` (bundle entry) and `./worker` (`workflowsPath`, `createActivities(deps)`, `ensureReconcileSchedule`); `./admission` gains `startAttempt(client, db, attemptId)` and `startAdmitted(receipt, {startAttempt, log})`, the one call W6-08's command controllers make after an admission (the post-admission start rule lives in the package, never in `apps/api`).
- **Injected `hints?: {storyChanged(storyId)}`** with a no-op default on `createActivities(deps)`; called after publish, seal, close and opening admission commit. W6-08 supplies the implementation.
- **WVW-07 amendment:** `eraseContent` sets `erasure_pending_at` on each running attempt it locks; its other behavior is unchanged.
- **Native role:** the native suite runs under the disposable composition fixture role from W6-04 T07. Production grants for the composed transactions (T1, T2, B, publish) are a HELD funded-activation gate ([group README](../EPIC.md#funded-activation-outside-construction)).
- **Excluded:** HTTP and SSE (W6-08); payload codec and claim check (W6-07b); live provider calls, funded lanes, Usage lane concurrency, OD-W6-10, continue-as-new and Run transfer (DUR §9 denies them); research child (DEL, not in Wave VI); shared namespaces, buckets and lifecycle rules (deployment, held).

## Collisions

- **Migration stream:** after W6-06.
- **`src/content/erase.ts` (WVW-07):** T05 edits only the attempt-lock block.
- **`apps/worker`:** WRK-D01 (Wave VII) builds on this host; no parallel host is created.
- **`pnpm` catalog:** `@temporalio/*` 1.24.0 moves into the catalog (custodian).

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T07. **Proof:** [PROOF](VERIFICATION.md).
- **Split.** Payload confidentiality, claim check and replay tooling are a generic Temporal concern owned by FND, built from `main` without Wave V, so they form [W6-07b](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--w6-07b-temporal-payload-codec/ISSUE.md) and can run in parallel now. Step custody, Workflow and host stay together: the Workflow, its Activities and the custody transactions are one atomic financial boundary, and a partial join would leave a Workflow that can send without custody.

## Design-level acceptance left open

- Pinned OpenRouter early effect id (DUR §12 case 17) and funded activation runbook for id-less held lanes: W6-05 and owner.
- Deployment rollout of Worker Deployments in a shared environment: held.

## Planned specification and implementation delta | planned-impact.v1

| Plane     | Disposition                                                                                                                                     | Evidence                 |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| Product   | unchanged                                                                                                                                       | owner ratification       |
| Technical | unchanged at planning; `docs/technical/platform/` Temporal host statement updated at closure if a canon page names `apps/worker` as exiting 1   | closure check            |
| Code      | changed: files above; negative: no paid Activity retries, no permit outside the step module, no send after an erased input, no release after T2 | [PROOF](VERIFICATION.md) |
| Related   | group README register; WVW-07 erasure amendment noted in its packet at closure                                                                  | link health              |

## Reconciliation ledger (required before Done)

At closure: group README; DUR §11 Story Play, FND and WRK rows; CONVERGENCE §9.
