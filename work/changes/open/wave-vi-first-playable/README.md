# Wave VI first playable | construction group

**Standing (2026-12-06):** every Change here is **PLANNED — not commissioned**.
- The six Wave VI designs and their [shared contracts](../../../designs/committee/first-playable/CONVERGENCE.md) were owner-ratified on 2026-12-06 at `7aa286d42`. The ratification covered design and canon promotion and construction planning. It is recorded in the [committee README](../../../designs/committee/first-playable/README.md).
- Construction dispatch needs a separate owner commission.
- Not authorized: integration of implementation source into main, paid calls, funded activation, Worker activation in shared environments, deployment, Usage lane concurrency, OD-W6-10, fork, and Collections withdrawal.
- Every proof is NOT RUN.

## Basis

| Item | Value |
| --- | --- |
| Authority | Shared contracts in [CONVERGENCE](../../../designs/committee/first-playable/CONVERGENCE.md). Design candidates: [FSX](../../../designs/open/first-story-experience/E2-CANDIDATE.md), [SCP](../../../designs/open/starter-content/E2-CANDIDATE.md), [DUR](../../../designs/open/durable-agent-execution/E2-CANDIDATE.md), [LWP](../../../designs/open/agent-streaming/E2-CANDIDATE.md), [DWB](../../../designs/open/story-workbench/E2-CANDIDATE.md), [PLIB](../../../designs/open/product-library/E2-CANDIDATE.md). Canon: [spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md), [HTTP contracts](../../../../docs/technical/platform/http-api-and-client-contracts.md), [identities](../../../../docs/technical/platform/identities-and-access.md), [security](../../../../docs/technical/platform/security-and-trust-boundaries.md). |
| Planning base | Main `9ec1a05f4`. Source anchors for Stories, Storyteller, Collections and Story Play were taken from the Wave V target `implementation/domain-wave-v` (`26a3e2d2f`). Story Play anchors are the planned WVW-07/08 outputs and are rechecked at dispatch. |
| Wave V dependency | [Wave V writer group](../wave-v-writer/README.md): WVW-07, WVW-08 (including T05a exact edition reads) and WVW-10 must be joined and merged to main before any Change that consumes them is dispatched. |
| Route | Material multi-task delegation. Each Change has CHANGE, TASKS, SOURCE-MAP and PROOF. Dispatch requires one readiness review and an owner commission. |
| Branches | Integration target `implementation/wave-vi-first-playable`, created from main after the commission. Each Change uses `change/w6-NN-<slug>` from that target and joins it, never main. |

## Changes

| Change | Outcome | Source predecessors | Can start before Wave V merges |
| --- | --- | --- | --- |
| [W6-01](w6-01-stories-successor/CHANGE.md) | Stories successor: creative settings, provenance, launch intent v2 | Wave V; W6-02 T01 (settings schema) | No |
| [W6-02](w6-02-storyteller-builtins/CHANGE.md) | Storyteller built-in profiles, skills, creative defaults, operator publisher | Wave V (WVW-03/04) | Content files only |
| [W6-03](w6-03-starter-content/CHANGE.md) | Starter templates, Bell Beneath the Tide, verified `publishPreparedOpening` | T04: W6-02 T06. T05: WVW-07/08, W6-02 | **T01–T03 yes** |
| [W6-04](w6-04-usage-composition/CHANGE.md) | Usage `financeTransaction` composition, tx-scoped operations, Run binding, sponsored funding | None (T07 migration waits for the target) | **Yes, except T07** |
| [W6-05](w6-05-models-agents-execution/CHANGE.md) | Models production step adapter, provider fetch wrapper, transport factory, preview sink; Agents `notInvoked` | None | **Yes** |
| [W6-06](w6-06-launch-admission/CHANGE.md) | Launch quotes, finance-first command admission, status recovery | WVW-07/08, W6-01, W6-03, W6-04 | No |
| [W6-07b](w6-07b-temporal-payload-codec/CHANGE.md) | Temporal payload codec and claim check | None | **Yes** |
| [W6-07](w6-07-durable-execution/CHANGE.md) | Durable steps, custody, Workflow, generic Worker host | WVW-07/08, W6-04, W6-05, W6-06, W6-07b | No |
| [W6-08](w6-08-http-surface/CHANGE.md) | Player HTTP, session incarnation tag, player progress stream | W6-01/02/03/06/07, Wave V | **T01 (tag and guard) yes** |
| [W6-09](w6-09-first-story-web/CHANGE.md) | First-story web journey | W6-08; reference picker needs W6-10b T03 | No |
| [W6-10](w6-10-workbench/CHANGE.md) | Developer workbench, designation, dev progress stream, preview publisher | W6-06, W6-07, W6-08, W6-10b T02 | No |
| [W6-10b](w6-10b-library/CHANGE.md) | Product Library first-story slice: reference catalogue, story archive, shared viewer | Wave V including WVW-08 T05a; W6-08 | No |
| W6-11 | Joint provider-free qualification of the first-story journey (FSX, LWP, DWB real-browser proofs) | All of the above | Not yet planned. Planned after readiness, once the browser-harness decision (gap 23) is made |

**Critical path:** Wave V (WVW-10 → 07 → 08) → W6-02 → W6-01 → W6-06 → W6-07 → W6-08 → W6-09/W6-10 → W6-11.

**Early-start set:** W6-04 (T01–T06), W6-05, W6-07b, W6-03 T01–T03 and W6-08 T01 touch only packages that are identical on main and the Wave V target. If commissioned, they can run now on `implementation/wave-vi-first-playable` cut from main.

## Collisions (serialize; not dependencies)

- **Migration stream.** Generate each migration from the joined target in join order, last, and never renumber by hand. The order is Wave V (0004, WVW-10, WVW-07, WVW-08), then W6-02, W6-01, W6-04 T07, W6-06, W6-07 and W6-10.
- **Lockfile and manifests** belong to the custodian. New dependencies:
  - `ai` and the provider SDK, promoted to Models in W6-05;
  - the `@temporalio` catalog move in W6-07;
  - `content-packages` added to `story-play` in W6-03;
  - `@tanstack/react-query` in W6-09;
  - `diff` in W6-10;
  - the new packages `tools/storyteller-publish` (W6-02) and `@offscreen/temporal-payloads` (W6-07b).
- **`eslint.config.mjs` and `module-graph.mjs`** are shared by W6-04, W6-07b and W6-07.
- **App and registry files:**
  - `apps/api` `app.module.ts` and `env.schema.ts`: W6-08, W6-10 and W6-10b;
  - `apps/web` `next.config.ts`: W6-09, W6-10 and W6-10b;
  - `apps/worker`: W6-07, then W6-10.
- **Cross-Change files:**
  - W6-10 T02 edits W6-06's `launch.ts` after W6-06 joins;
  - W6-08 adds hint wiring into W6-06 and W6-07 files after they join;
  - the Collections `index.ts` is written by WVW-08 T05a first, then W6-10b.

## Storage facts consumed from WVW-10 (candidate `56adf07df`, not yet joined)

- The delta encoder sets `hashLog` and `chainLog`; no packet restates codec parameters.
- Every content row lock needs a column `UPDATE` grant. STOR-INV-1 §7.1 grants the erasure columns plus `class` on `story_play_content` to the runtime role. W6-07 transaction B relies on this; the native proof runs as `game_runtime`.
- Edition adoption requires READ COMMITTED. No Wave VI Change adopts an edition.
- The grep decode deadline maps to `deadline`.

## Open gaps carried to readiness

Gaps found during planning. None reopens a ratified design. Each item names the owner or blocker that resolves it.

| # | Gap | Destination |
| --- | --- | --- |
| 1 | The WVW-08 prepared `release` value lacks `offered_intentions`, but passage publication requires it | WVW-08 packet (Wave V). W6-03 T05 stops if it is missing |
| 2 | Placement of the prepared experience's `START.md` (story direction, corpus document or presentation) | Design coordinator, at readiness. Blocks W6-06 prepared launch |
| 3 | Prepared-release lock vocabulary; the packet accepts only `invention.<domain>` and refuses anything else | Readiness confirms the fail-closed default |
| 4 | Expiry of the Begin consent for automatic advance to the opening (`consent_expired`) | Design coordinator. Blocks W6-06 T05 |
| 5 | Phase cap amounts are not ratified; the packet takes them as validated configuration | **Owner**, before funded activation (not a construction blocker) |
| 6 | Zero-cost authored admission for a prepared launch and its entitlement policy | DUR/SCP confirmation, at readiness |
| 7 | The quote needs a read of the route's current price digest, which W6-04 lacks | W6-04 task addition, at readiness |
| 8 | T2 takes the shared content scope lock, to cover input erasure between T1 and T2 | Readiness confirms; it matches the DUR §7.1 lock order |
| 9 | Releasing a reserved try is its own transaction; `recover-step` stays read-only | Readiness confirms |
| 10 | Codec home is a new `@offscreen/temporal-payloads` package | Architecture-boundary check at readiness |
| 11 | The actor (AuthN user) row lock is not Usage's, so the actor-before-payer order is unresolved | Readiness. W6-06 composes it |
| 12 | Whether publication clearance treats an acknowledged hold on a settled or released attempt as resolved | Usage counterpart confirmation |
| 13 | Where the request-bytes digest comes from before the send (serialize once, then require identical bytes) | Readiness. Any difference is a stop |
| 14 | W6-05 switches the production step to `streamText` and lets tool-call parts through the guard | Readiness. This changes the proven path |
| 15 | Name of the effect-id header | Configuration; proof held with the paid-call gates |
| 16 | Inspection designation at launch; readiness should decide between an injected `designate` dependency in W6-06 T04 and a W6-10 edit | Readiness |
| 17 | Progress hint port added by W6-08 after W6-06 and W6-07 join | Readiness. The 15 s heartbeat keeps the stream correct without hints |
| 18 | `StoryView.version` and `status_ordinal` are derived from the projection, with no new column | Readiness |
| 19 | FSX lists 429 but no rate limits; only the LWP stream caps are planned | Readiness |
| 20 | Preview publisher moved from W6-08 to W6-10, because `canDisclose` reads the designation | Readiness |
| 21 | Owner of the `OFFSCREEN_DEPLOYMENT` setting: `@offscreen/story-play/inspection` | Readiness |
| 22 | `devCapabilities` on `/me` for the Hold and Inspect controls | Readiness |
| 23 | No Playwright or browser harness exists in the repository | W6-11 planning; harness decision |
| 24 | Shared `OwnerScope` placed in `@offscreen/authn-web` | Architecture-boundary check at readiness |
| 25 | `diff` (jsdiff) for the workbench; the shared viewer at `packages/web/document-viewer` | Architecture-boundary check at readiness |

## Funded activation (outside construction)

Funded multi-user activation stays held until three things are in place:
- the Usage lane-concurrency selection, a successor to be commissioned (see [DUR §7.2](../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#72-failure-windows-and-the-usage-attempt-as-the-fence));
- a named operator runbook for lanes blocked by id-less attempts;
- the phase cap amounts (gap 5).

The paid-call wire proofs (C01, H01, H02) and the effect-id availability proof also need separate permission.
