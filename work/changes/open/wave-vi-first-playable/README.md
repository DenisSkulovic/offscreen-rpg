# Wave VI first playable | construction group

**Standing (2026-12-06):** the **early-start set is COMMISSIONED** by the owner on 2026-12-06, through direct approval of the [commission briefing](https://claude.ai/artifact/RyHQQoAYR7rA2yq5j3vYLs), from packets `3faa22cc4`:
- W6-04 T01–T06, W6-05, W6-07b, W6-03 T01–T03 and W6-08 T01;
- later W6 tasks are released as their recorded predecessors join, with no repeated routine approvals;
- target `implementation/wave-vi-first-playable`, cut from main;
- resources: disposable PostgreSQL 18 and a local Temporal dev server only.
- The six Wave VI designs and their [shared contracts](../../../designs/committee/first-playable/CONVERGENCE.md) were owner-ratified on 2026-12-06 at `7aa286d42`. The ratification covered design and canon promotion and construction planning. It is recorded in the [committee README](../../../designs/committee/first-playable/README.md).
- Not authorized: integration of implementation source into main, paid calls, funded activation, Worker activation in shared environments, deployment, Usage lane concurrency, OD-W6-10, fork, and Collections withdrawal.
- Every proof is NOT RUN.

## Basis

| Item | Value |
| --- | --- |
| Authority | Shared contracts in [CONVERGENCE](../../../designs/committee/first-playable/CONVERGENCE.md). Design candidates: [FSX](../../../designs/open/first-story-experience/E2-CANDIDATE.md), [SCP](../../../designs/open/starter-content/E2-CANDIDATE.md), [DUR](../../../designs/open/durable-agent-execution/E2-CANDIDATE.md), [LWP](../../../designs/open/agent-streaming/E2-CANDIDATE.md), [DWB](../../../designs/open/story-workbench/E2-CANDIDATE.md), [PLIB](../../../designs/open/product-library/E2-CANDIDATE.md). Canon: [spending and entitlements](../../../../docs/technical/platform/spending-and-entitlements.md), [HTTP contracts](../../../../docs/technical/platform/http-api-and-client-contracts.md), [identities](../../../../docs/technical/platform/identities-and-access.md), [security](../../../../docs/technical/platform/security-and-trust-boundaries.md). |
| Planning base | Main `9ec1a05f4` (packages unchanged on main `6f93fcd1c`). Source anchors for Stories, Storyteller, Collections and Story Play were taken from the Wave V target `implementation/domain-wave-v`, now at `10aaebc81` (WVW-10 joined, migration 0005; Stories and Storyteller unchanged since `26a3e2d2f`, Collections line numbers shifted). Story Play anchors are the planned WVW-07/08 outputs; all anchors are rechecked at dispatch. |
| Wave V dependency | [Wave V writer group](../wave-v-writer/README.md): WVW-07, WVW-08 (including T05a) and WVW-10 are in main `c7ed34cd214d9c27a627269547825330f7cf24da`, source `56c5a11a493253d9ca7e032528f8783afa67d10c`. That is source integration, not acceptance. This target contains that main. WVW-09 is joined and its joint native qualification passed (147/147, review ACCEPT); it is in main `02951092d2cc557512849768f2be358b62861aae` (2026-12-07), so W6-11's WVW-09 edge is satisfied. W6-11's other predecessors remain binding. WVW-10 G03/G04 stay with the acceptance lead and do not gate W6 construction. |
| Route | Material multi-task delegation. Each Change has CHANGE, TASKS, SOURCE-MAP and PROOF. Dispatch requires one readiness review and an owner commission. |
| Branches | Integration target `implementation/wave-vi-first-playable`, created from main after the commission. Each Change uses `change/w6-NN-<slug>` from that target and joins it, never main. |

## Changes

| Change | Outcome | Source predecessors | Can start before Wave V merges |
| --- | --- | --- | --- |
| [W6-01](../../archive/2026-12/other/2026-12-07--w6-01-stories-successor/CHANGE.md) | Stories successor: creative settings, provenance, launch intent v2 | Wave V; W6-02 T01 (settings schema) | No |
| [W6-02](../../archive/2026-12/other/2026-12-07--w6-02-storyteller-builtins/CHANGE.md) | Storyteller built-in profiles, skills, creative defaults, operator publisher | Wave V (WVW-03/04) | Content files only |
| [W6-03](../../archive/2026-12/other/2026-12-07--w6-03-starter-content/CHANGE.md) | Starter templates, Bell Beneath the Tide, verified `publishPreparedOpening` | T04: W6-02 T06. T05: WVW-07/08, W6-02 | **T01–T03 yes** |
| [W6-04](../../archive/2026-12/other/2026-12-06--w6-04-usage-composition/CHANGE.md) | Usage `financeTransaction` composition, tx-scoped operations, Run binding, sponsored funding | None | **Yes** |
| [W6-05](../../archive/2026-12/other/2026-12-06--w6-05-models-agents-execution/CHANGE.md) | Models production step adapter, provider fetch wrapper, transport factory, preview sink; Agents `notInvoked` | None | **Yes** |
| [W6-06](w6-06-launch-admission/CHANGE.md) | Launch quotes, finance-first command admission, status recovery | WVW-07/08, W6-01, W6-03, W6-04 | No |
| [W6-07b](../../archive/2026-12/other/2026-12-06--w6-07b-temporal-payload-codec/CHANGE.md) | Temporal payload codec and claim check | None | **Yes** |
| [W6-07](w6-07-durable-execution/CHANGE.md) | Durable steps, custody, Workflow, generic Worker host | WVW-07/08, W6-04, W6-05, W6-06, W6-07b | No |
| [W6-08](w6-08-http-surface/CHANGE.md) | Player HTTP, session incarnation tag, player progress stream | W6-01/02/03/06/07, Wave V | **T01 (tag and guard) yes** |
| [W6-09](w6-09-first-story-web/CHANGE.md) | First-story web journey | W6-08; reference picker needs W6-10b T03 | No |
| [W6-10](w6-10-workbench/CHANGE.md) | Developer workbench, designation and hold providers, `/api/dev/capabilities`, dev progress stream, preview publisher | W6-06, W6-07, W6-08, W6-10b T02 (viewer) and T03 (`offscreenDeploymentSchema`) | No |
| [W6-10b](w6-10b-library/CHANGE.md) | Product Library first-story slice: reference catalogue, story archive, shared viewer, the one deployment enum | Wave V including WVW-08 T05a; W6-08; T04 also needs W6-09 T01 | No |
| [W6-11](w6-11-joint-qualification/CHANGE.md) | Joint provider-free qualification: Playwright first-story journey, live progress and accessibility, workbench and library, process faults, T0 lock-hold and evidence measurements, and a combined receipt | All W6-01..10b joined, plus WVW-09 | No |

**Critical path:** Wave V (WVW-07 → WVW-08, including T05a) on main → W6-02 → W6-01 → W6-06 → W6-07 → W6-08 T02–T07 → W6-09, W6-10 and W6-10b → W6-11.

## Construction state and resume schedule (2026-12-06)

**Released:** main `5ee05cc13e207d0f3ad1f176901bf06fb56b073b` is merged into this target at `986d12e11`. W6-04, W6-02, W6-01 and W6-03 from the current construction round are joined. Implementation source does not go to main.

| Change | State | Branch and worktree (preserved) |
| --- | --- | --- |
| W6-07b | DONE at source scope, joined `664a8b6f9` | Retired |
| W6-05 | DONE at source scope, joined `84f88fd2e` | Retired |
| W6-04 | DONE at source scope, joined `64775a900`; G02 native 63/63 (migration `0008_lying_union_jack.sql` is on this target) | Retired |
| W6-03 | DONE at source scope, joined `3a13f74bf`; Story Play native 154/154; no migration. G03 prepared launch is NOT RUN ([receipt](../../archive/2026-12/other/2026-12-07--w6-03-starter-content/PROOF.md#receipt-2026-12-07)) | Retired |
| W6-08 | T01 accepted (`228a6f4d6`). T02–T07 wait for W6-06/07. `refusal-codes.ts` does not exist yet | `change/w6-08-http-surface`, `../offscreen-rpg-w6-08-http-surface` |
| W6-02 | DONE at source scope, joined `8857d0e36`; G02 native 31/31 (migration `0009_serious_thunderbolt.sql` is on this target). G03 STO acceptance is NOT RUN and stays with group acceptance ([receipt](../../archive/2026-12/other/2026-12-07--w6-02-storyteller-builtins/PROOF.md#receipt-2026-12-07)) | Retired |
| W6-10b | T01 and T02 committed at `47d41be72`. Accepted RH-MAINT-01 Collections correction `cacb7a4a0` (branch head `2efafd8ef`) integrates with this Change. T03 waits for `apps/api/src/http/refusal-codes.ts`. **For its coordinator:** the packet header still reads PLANNED — not commissioned; reconcile it | `change/w6-10b-library`, `../offscreen-rpg-w6-10b-library` |
| [RH-MAINT-01](../../archive/2026-12/other/2026-12-07--rh-maint-01-input-correctness/CHANGE.md) (repository maintenance, not a W6 Change) | Publisher containment joined `dc78030c0`; publisher tests 17/17 on the merged tree. Releases no W6 task or gate | Retired |
| W6-01 | DONE at source scope, joined `4c747d566`; native Stories 32/32 and Story Play 148/148 (migration `0010_fearless_scarlet_spider.sql` is on this target). G03 Stories acceptance is NOT RUN and stays with W6-06 and group acceptance ([receipt](../../archive/2026-12/other/2026-12-07--w6-01-stories-successor/PROOF.md#receipt-2026-12-07)) | Retired |
| W6-06, 07, 09, 10, 11 | Not started. W6-11's WVW-09 edge is satisfied (main `02951092d`); it still waits for every other predecessor | None yet |

**Dispatch order.** Completed source stays on its Change branch until a guarded join. Tasks not ordered against each other may run in parallel. Implementation source does not go to main.

1. W6-10b T01–T02 are committed on its Change branch.
2. W6-04, W6-02, W6-01 and W6-03 are joined.
3. W6-10b T03 after T01 and after W6-08 creates the refusal table.
4. W6-06: its source predecessors are joined. Before dispatch, the planner settles how the prepared launch passes its origin, because `admitInTransaction` creates the story itself ([W6-03 receipt](../../archive/2026-12/other/2026-12-07--w6-03-starter-content/PROOF.md#receipt-2026-12-07)).
5. W6-07 after W6-06. W6-05 and W6-07b are joined.
6. W6-08 T02–T07.
7. W6-09, W6-10 and the rest of W6-10b.
8. W6-11 after every other predecessor. WVW-09 is satisfied: joint native 147/147 on main `02951092d` (the earlier candidate `5516cdda0`, 128 PASS / 17 FAIL, is superseded).

**Open checks on this target after the main merge** (none is a Wave VI Change gate unless that Change lists it):

| Check | Finding | Owner |
| --- | --- | --- |
| ESLint | Baseline findings remain in `apps/api`, `apps/worker/test` and one Usage integration test, which W6-07 and W6-08 touch | Each file's owner |
| `repo:module-graph` | Fails on the baseline; no Wave VI proof depends on it | MONO (retirement) |
| Workspace import declared only in `devDependencies` | `lint:deps` does not refuse it from production source, and does not check package-level cycles, until MONO’s retirement join adds its reduced manifest and cycle checks to `lint:deps` | MONO |
| Turbo test inputs | `content/` is outside the `content-packages` and `story-play` test inputs, so a content-only edit can return a cached PASS | MONO |

**Migration numbers:** this target carries 0000–0010 (`0010_fearless_scarlet_spider.sql` adds the Stories settings and origin columns). The migration stream is free; the next migration is generated from this target. Numbers are never assigned by hand. W6-03, W6-05, W6-07b, W6-08, W6-09, W6-10b and W6-11 add no migration.

**UI-D01 coordination:**
- UI-D01 E2 (the design-system evolution) is an open, unratified investigation. It is comparing Base UI, React Aria and Mantine in [UI-D01 E2](https://github.com/DenisSkulovic/offscreen-rpg/blob/e8281de08d5fe78fbd9302224d785d2d3ad7711a/work/designs/open/ui-foundation/E2-INVESTIGATION.md).
- Wave VI does not adopt any E2 candidate and adds no shared primitive to `packages/web/design-system`. W6-09, W6-10 and W6-10b consume the ratified E1 `@offscreen/design-system` as it stands. Their screen-specific components stay inside their own feature packages (`stories-web`, `story-play-web`, `story-workbench`, `library`, `document-viewer`).
- **If UI-D01 E2 is ratified before W6-09 dispatches:** those coordinators consume its ratified primitives, which is a successor-owned adaptation.
- **If it is ratified later:** UI-D01's construction owns migrating these screens.
- UI-D01's convergence reads these packets as consumer evidence (FSX, DWB and PLIB inputs). No Wave VI task waits on UI-D01.

## Readiness (2026-12-06)

**How the packets were reviewed:**
1. One independent readiness review in three cluster passes, at `a50c726e8`.
2. One correction, at `a4881fcbb`.
3. A focused independent confirmation of that correction. It confirmed every prior High and found three new card-level Highs (N1–N3).
4. The coordinator corrected N1–N3 at `49b8d4b07`. Each was a one-line card fix verified directly against Usage source (`db/tables.ts:41–56`, `settlement.ts:906–910`, `dispatch.ts:577–598`), so no further review pass was run. Each executor re-checks these anchors at dispatch.

**Verdicts:**

| Change | Verdict |
| --- | --- |
| W6-03, W6-05, W6-07b | READY |
| W6-04 | READY WITH EXPLICIT LIMITS: T07 waits for the target, and the native suites use a disposable fixture role |
| W6-01, W6-02, W6-06, W6-07, W6-08 (T01 READY now), W6-09, W6-10, W6-10b | READY (dependency-gated) |

**First eligible dispatch set**, after a commission, on `implementation/wave-vi-first-playable` cut from main:
- W6-04 T01 → T02 → T03 → T04, with T05 in parallel and T06 after T01;
- W6-05;
- W6-07b;
- W6-03 T01–T03;
- W6-08 T01.

**Deferred** (recorded, not blocking): log or count concealed `corrupt` library reads; name the reader outcome that maps to 503; W6-10b T02 could also start early.

## Collisions (serialize; not dependencies)

- **Migration stream.** Generate each migration from the joined target in join order, last, and never renumber by hand. The order is Wave V (0004, WVW-10 as 0005, then WVW-07 and WVW-08), then W6-04 (0008), W6-02 (0009), W6-01 (0010), W6-06, W6-07 and W6-10 (see the resume schedule).
- **Lockfile and manifests** belong to the custodian. New dependencies:
  - `ai` and the provider SDK, promoted to Models in W6-05;
  - the `@temporalio` catalog move in W6-07;
  - `content-packages` added to `story-play` in W6-03;
  - `@tanstack/react-query` in W6-09;
  - `diff` in W6-10;
  - the new packages `tools/storyteller-publish` (W6-02) and `@offscreen/temporal-payloads` (W6-07b).
- **`eslint.config.mjs` and `.dependency-cruiser.cjs`** are shared by W6-04, W6-07b and W6-07. `module-graph.mjs` remains until MONO retires it and is no Wave VI proof obligation. **Wave VI releases the analyzer** to MONO-D01-07 on that condition: the retirement keeps its reduced manifest and cycle checks inside `lint:deps` (the candidate script at `a517f50b4` passes on this target) and keeps `domain-no-nestjs` with its fixtures.
- **App and registry files:**
  - `apps/api` `app.module.ts` and `env.schema.ts`: W6-08, W6-10 and W6-10b;
  - `apps/web` `next.config.ts`: W6-09, W6-10 and W6-10b;
  - `apps/worker`: W6-07, then W6-10.
- **Cross-Change files:**
  - W6-06 and W6-07 declare the `designate`, `holdPermitted` and `hints` dependencies with defaults; W6-08 and W6-10 only supply providers, so no Change edits another's composer files;
  - `apps/api/src/http/refusal-codes.ts` (typed `satisfies Record<RefusalCode, number>`): created by W6-08, extended by W6-10 and W6-10b;
  - `packages/domain/story-play/src/deployment.ts`: created by W6-10b T03, extended by W6-10 T01;
  - Story Play's launch input and fixtures carry the required `creativeSettings` (W6-01);
  - the Collections `index.ts` is written by WVW-08 T05a first, then W6-10b.

## Storage facts consumed from WVW-10 (joined into `implementation/domain-wave-v` at `10aaebc81`)

- The delta encoder sets `hashLog` and `chainLog`; no packet restates codec parameters.
- Every content row lock needs a column `UPDATE` grant. STOR-INV-1 §7.1 grants the erasure columns plus `class` on `story_play_content` to the runtime role, and W6-07 transaction B relies on this. Transactions that also write Usage tables (T0, T1, T2, B, publish) cannot run as `game_runtime`: migration `0001` revokes every Usage privilege from it. Their native suites (W6-04 T07, W6-06 T07, W6-07 T07) run under a disposable composition fixture role granted exactly the Story Play runtime grants plus the narrow Usage custody grants (W6-04 T07); production provisioning is a held funded-activation gate below.
- Edition adoption requires READ COMMITTED. No Wave VI Change adopts an edition.
- The grep decode deadline maps to `deadline`.

## Open gaps carried to readiness

Gaps found during planning and closed by the readiness reviews of `a50c726e8`. None reopens a ratified design.

| # | Gap | Destination |
| --- | --- | --- |
| 1 | The WVW-08 prepared `release` value lacks `offered_intentions`, but passage publication requires it | **Resolved in Wave V packets:** WVW-08 CHANGE item 3 and T04 carry `offeredIntentions: [{label, intent}]` (1..4) at `723453ad5` (branch `docs/wvw-07-09-readiness`, focused confirmation pending). The W6-03 T05 stop remains as a backstop |
| 2 | Placement of the prepared experience's `START.md` | Resolved: it becomes the prepared story's Stories `direction`, written in T0 from `verifyPreparedRelease().start`; title and summary come from `experience.json` (W6-06 T04) |
| 3 | Prepared-release lock vocabulary | Resolved: fail-closed `invention.<domain>` is the complete v1 vocabulary (W6-03 T01) |
| 4 | Expiry of the Begin consent for automatic advance | Resolved: valid iff signed `priceDigest` and route match current, opening cap ≤ consented cap, actor still a participant, initialization deadline not passed; else `consent_expired` (W6-06 T05) |
| 5 | Phase cap amounts are not ratified; the packet takes them as validated configuration | **Owner**, before funded activation (not a construction blocker) |
| 6 | Zero-cost authored admission for a prepared launch | Resolved: no Usage operation and no `financeTransaction`; authority is Stories creation plus the launch rate limit; a non-financial creation quota is an owner/Entitlements follow-up (W6-06 T04) |
| 7 | The quote needs the route's price digest | Resolved: `priceDigest = sha256(canonical{route, version, provider, model, priceVersion, unit prices})` from validated configuration, used in quote, `Admission`, step quote and trusted context (W6-06 T02) |
| 8 | T2 takes the shared content scope lock | Resolved: confirmed at canonical position finance → scope → attempt (W6-07 T02) |
| 9 | Releasing a reserved try | Resolved: separate `release-step` Activity calls `releaseUnsentStep`; `recover-step` stays read-only (W6-07 T02, T04) |
| 10 | Codec home | Resolved: `@offscreen/temporal-payloads` accepted as a foundation package (W6-07b T01) |
| 11 | Actor-before-payer order | Resolved: `lockActorAndPayer` takes `pg_advisory_xact_lock(hashtextextended('actor:'||id, 0))` before the payer `FOR SHARE`; future AuthN authority writers take the same key (W6-04 T04) |
| 12 | Publication clearance on acknowledged holds | Resolved: reuses `inspectOperation`'s unresolved predicate exactly (W6-04 T04) |
| 13 | Request-bytes digest source | Resolved: `prepareWire` twice before T1, identical bytes required, else no reservation; sha256 and size bind `wireDigest`, `bytesDigest`, `input_manifest` (W6-07 T02) |
| 14 | `streamText` for the production step | Resolved: accepted with an equivalence test of the former `generateText` fixtures (W6-05 T05) |
| 15 | Name of the effect-id header | **Open:** configuration; proof held with the paid-call gates |
| 16 | Inspection designation at launch | Resolved: W6-06 owns `inspect` and calls an injected `designate` with a refusing default; W6-10 supplies the provider (W6-06 T04, W6-10 T02) |
| 17 | Progress hint port | Resolved: `hints?: {storyChanged}` with a no-op default declared in W6-06 and W6-07; W6-08 supplies it (W6-06 T04, W6-07 T04) |
| 18 | `StoryView.version` and `status_ordinal` | Resolved: derived, no column; `version` is an opaque equality token, ordering by client request sequence; `status_ordinal` is a projected-phase comparison (W6-08 T03, W6-09 T05) |
| 19 | Route rate limits | Resolved for the POC: not a blocker; before external onboarding `@nestjs/throttler` with Redis storage keyed by actor on the launch and mutation routes, values from validated config needing an owner value (W6-08 CHANGE) |
| 20 | Preview publisher owner | Resolved: W6-10; W6-05 reconciled (W6-10 T04) |
| 21 | Owner of `OFFSCREEN_DEPLOYMENT` | Resolved: `offscreenDeploymentSchema` in `packages/domain/story-play/src/deployment.ts`, landed by W6-10b T03, extended by W6-10 T01 |
| 22 | Developer capabilities for the Hold and Inspect controls | Resolved: `GET /api/dev/capabilities` in `DevStoriesModule`, 404 outside the POC; `/me` unchanged (W6-10 T05) |
| 23 | Browser harness | Resolved: Playwright per stack web; W6-11 installs `@playwright/test` at `apps/web/playwright.config.ts` with `apps/web/e2e/`, a `webServer` over disposable PostgreSQL, Redis and Temporal, Chromium, no provider (W6-11) |
| 24 | Shared `OwnerScope` | Resolved: stays in `@offscreen/authn-web`, mounted only by the app layout; capability packages take `ownerTag` as a prop and set the header themselves (W6-09 T01) |
| 25 | `diff` and `packages/web/document-viewer` | Resolved: confirmed (W6-10 T03, W6-10b T02) |

## Funded activation (outside construction)

Funded multi-user activation stays held until four things are in place:
- the Usage lane-concurrency selection, a successor to be commissioned (see [DUR §7.2](../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#72-failure-windows-and-the-usage-attempt-as-the-fence));
- a named operator runbook for lanes blocked by id-less attempts;
- the phase cap amounts (gap 5);
- production database role provisioning for the composed transactions: a per-column grant census for the runtime role over the Usage tables, chosen by the Usage owner with a security review. Migration `0001`, its ACL assertion and canon L43 stay unchanged until then; construction proofs use the disposable fixture role.

The paid-call wire proofs (C01, H01, H02) and the effect-id availability proof also need separate permission.
