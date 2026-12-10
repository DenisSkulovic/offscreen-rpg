# First playable | epic

**Standing (2026-12-06):** the **early-start set is COMMISSIONED** by the owner on 2026-12-06, through direct approval of the [commission briefing](https://claude.ai/artifact/RyHQQoAYR7rA2yq5j3vYLs), from packets `3faa22cc4`:
- W6-04 T01–T06, W6-05, W6-07b, W6-03 T01–T03 and W6-08 T01;
- later W6 tasks are commissioned and released by the task-level source prerequisites and proof boundaries below, with no repeated routine approvals. Source authorship need not wait for an entire predecessor Change to join; actual joins retain their required proof and real source dependencies;
- target `implementation/wave-vi-first-playable`, cut from main;
- resources: disposable PostgreSQL 18 and a local Temporal dev server only.
- The six Wave VI designs and their [shared contracts](../CONVERGENCE.md) were owner-ratified on 2026-12-06 at `7aa286d42`. The ratification covered design and canon promotion and construction planning. It is recorded in the [committee README](../INITIATIVE.md).
- **Trunk construction (owner commission 2026-12-07):** recurring nonfinal checkpoints of Wave VI source into main are authorized, including incomplete source, temporary compilation or test failures and outstanding review or qualification. Main is the source-availability boundary. A checkpoint accepts nothing and marks no Change Done. Use ordinary non-force merges under the main join lock, then merge main back into the target and Change branches.
- Not authorized: deployment, paid calls, funded activation, shared Worker activation, unsafe migration execution or protected-data operations, Usage lane concurrency, OD-W6-10, fork, Collections withdrawal and uncommissioned product scope.
- Proof standing is recorded in each Change receipt and the construction state below; source joins do not establish joint acceptance.

## Basis

| Item | Value |
| --- | --- |
| Authority | Shared contracts in [CONVERGENCE](../CONVERGENCE.md). Design candidates: [FSX](../first-story-experience/E2-CANDIDATE.md), [SCP](../starter-content/E2-CANDIDATE.md), [DUR](../durable-agent-execution/E2-CANDIDATE.md), [LWP](../live-writer-progress/E2-CANDIDATE.md), [DWB](../story-workbench/E2-CANDIDATE.md), [PLIB](../product-library/E2-CANDIDATE.md). Canon: [spending and entitlements](../../../../../../docs/technical/platform/spending-and-entitlements.md), [HTTP contracts](../../../../../../docs/technical/platform/http-api-and-client-contracts.md), [identities](../../../../../../docs/technical/platform/identities-and-access.md), [security](../../../../../../docs/technical/platform/security-and-trust-boundaries.md). |
| Planning base | Main `9ec1a05f4` (packages unchanged on main `6f93fcd1c`). Source anchors for Stories, Storyteller, Collections and Story Play were taken from the Wave V target `implementation/domain-wave-v`, now at `10aaebc81` (WVW-10 joined, migration 0005; Stories and Storyteller unchanged since `26a3e2d2f`, Collections line numbers shifted). Story Play anchors are the planned WVW-07/08 outputs; all anchors are rechecked at dispatch. |
| Wave V dependency | [Wave V writer group](../../2026-12-10--domain-capabilities/implementation/EPIC.md): WVW-07, WVW-08 (including T05a) and WVW-10 are in main `c7ed34cd214d9c27a627269547825330f7cf24da`, source `56c5a11a493253d9ca7e032528f8783afa67d10c`. That is source integration, not acceptance. This target contains that main. WVW-09 is joined and its joint native qualification passed (147/147, review ACCEPT); it is in main `02951092d2cc557512849768f2be358b62861aae` (2026-12-07), so W6-11's WVW-09 edge is satisfied. W6-11's other predecessors remain binding. WVW-10 G03/G04 stay with the acceptance lead and do not gate W6 construction. |
| Route | Existing commissioned multi-Change batch. Each Change has CHANGE, TASKS, SOURCE-MAP and PROOF. Dispatch uses the current task-level release and scoped source checks; no repeated commission or blanket review. |
| Branches | One `change/w6-NN-<slug>` branch and worktree per Change, refreshed from main. `implementation/wave-vi-first-playable` is the group integration branch; its commits and the Change branches reach main at checkpoints. |

## Changes

| Change | Outcome | Source prerequisites for construction (not whole-Change join gates) | Standing |
| --- | --- | --- | --- |
| [W6-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-01-stories-successor/ISSUE.md) | Stories successor: creative settings, provenance, launch intent v2 | Wave V; W6-02 T01 (settings schema) | Joined |
| [W6-02](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-02-storyteller-builtins/ISSUE.md) | Storyteller built-in profiles, skills, creative defaults, operator publisher | Wave V (WVW-03/04) | Joined |
| [W6-03](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-03-starter-content/ISSUE.md) | Starter templates, Bell Beneath the Tide, verified `publishPreparedOpening` | T04: W6-02 T06. T05: WVW-07/08, W6-02 | Joined |
| [W6-04](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--w6-04-usage-composition/ISSUE.md) | Usage `financeTransaction` composition, tx-scoped operations, Run binding, sponsored funding | None | Joined |
| [W6-05](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--w6-05-models-agents-execution/ISSUE.md) | Models production step adapter, provider fetch wrapper, transport factory, preview sink; Agents `notInvoked` | None | Joined |
| [W6-06](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-06-launch-admission/ISSUE.md) | Launch quotes, finance-first command admission, status recovery | WVW-07/08, W6-01, W6-03, W6-04 (joined); T02b consumes corrected Usage T02a | Joined |
| [W6-07b](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-06--w6-07b-temporal-payload-codec/ISSUE.md) | Temporal payload codec and claim check | None | Joined |
| [W6-07](w6-07-durable-execution/ISSUE.md) | Durable steps, custody, Workflow, generic Worker host | T01 and independent T02 custody: joined WVW-07/08, W6-04/05/07b; financial and attempt bindings consume W6-06 exact outputs; T04 retrieval hold | Early schema/custody released |
| [W6-08](w6-08-http-surface/ISSUE.md) | Player HTTP, session incarnation tag, player progress stream | T02 host; T03 DTOs/list/publications; T04 subscriber/hints/stream mechanics; final projections and controllers consume exact W6-06/07 exports | Independent T02–T04 portions released |
| [W6-09](w6-09-first-story-web/ISSUE.md) | First-story web journey | T01 ownerTag source present on refreshed target; T02/T05 canonical DTOs from W6-08 T03; picker alone needs Library T03; live client needs phase contract | T01 released; then screen tasks |
| [W6-10](w6-10-workbench/ISSUE.md) | Developer workbench, designation and hold providers, `/api/dev/capabilities`, dev progress stream, preview publisher | T01 deployment schema from W6-10b T03; T02 composer/module seam; T03 exact evidence; T04 subscriber/preview seam; T06 viewer and inspection DTOs | Source portions released by actual seam |
| [W6-10b](w6-10b-library/ISSUE.md) | Product Library first-story slice: reference catalogue, story archive, shared viewer, the one deployment enum | T01/T02 committed; T03 deployment schema independent, controllers need guard/refusal/read contracts; T04 viewer + OwnerScope + Library DTOs | T03 early portions released |
| [W6-11](w6-11-joint-qualification/ISSUE.md) | Joint provider-free qualification: Playwright first-story journey, live progress and accessibility, workbench and library, process faults, T0 lock-hold and evidence measurements, and a combined receipt | Author fixtures/specs against settled interfaces; aggregate execution needs all W6-01..10b joined plus WVW-09 | Early authorship; final run held |

**Critical integration path:** W6-06 remaining admission/binding → W6-07 financial custody and durable runtime (RH-04 and scripted transport corrections at their affected seams) → W6-08 actual command/status/stream wiring → assembled player/Library/workbench routes → W6-11 aggregate proof. Independent HTTP, DTO, frontend, Library, inspection and durable-record source work overlaps that path. The exact limiting edge is reassessed from task receipts, not an assumed total order.

## Construction state and dispatch (2026-12-07)

**Released:** committed source is on main. A task may start as soon as the source and settled contract it consumes are on main; it does not wait for the producer Change to finish, pass native tests, be reviewed or archive. Four states stay distinct: source **available** (on main), source **complete**, Change **Done** (its own proof passed), and group **qualification** (W6-11). No duplicate DTOs, stand-in production adapters or competing implementations. Run focused checks only while building; broad and native suites and independent acceptance run on assembled checkpoints and stay owed to their Change.

| Change | State | Branch and worktree |
| --- | --- | --- |
| W6-07b | DONE at source scope, joined `664a8b6f9` | Retired |
| W6-05 | DONE at source scope, joined `84f88fd2e` | Retired |
| W6-04 | DONE at source scope, joined `64775a900`; G02 native 63/63 (migration `0008_lying_union_jack.sql` is on this target) | Retired |
| W6-03 | DONE at source scope, joined `3a13f74bf`; Story Play native 154/154; no migration. G03 prepared launch is NOT RUN ([receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-03-starter-content/VERIFICATION.md#receipt-2026-12-07)) | Retired |
| W6-02 | DONE at source scope, joined `8857d0e36`; G02 native 31/31 (migration `0009_serious_thunderbolt.sql` is on this target). G03 STO acceptance is NOT RUN and stays with group acceptance ([receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-02-storyteller-builtins/VERIFICATION.md#receipt-2026-12-07)) | Retired |
| W6-01 | DONE at source scope, joined `4c747d566`; native Stories 32/32 and Story Play 148/148 (migration `0010_fearless_scarlet_spider.sql` is on this target). G03 Stories acceptance is NOT RUN and stays with W6-06 and group acceptance ([receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-01-stories-successor/VERIFICATION.md#receipt-2026-12-07)) | Retired |
| W6-06 | DONE at source scope, joined `91ae241a3`; Story Play native 200/200, Usage native 73/73 (migration `0011_narrow_pyro.sql` is on this target); independent review: no Critical or High ([receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-06-launch-admission/VERIFICATION.md#receipt-t07-migration-and-gates-2026-12-07)). T0 lock-hold p99 is W6-11's | Retired |
| W6-08 | Routes, event stream and API wiring built; native HTTP 8 of 8. One authorization-affecting read fix awaits review; no funding provider | `change/w6-08-http-surface`, `../offscreen-rpg-w6-08-http-surface` |
| W6-10b | T01 to T04 built, including catalogue and archive routes and the archive screen. Native suite (T05) NOT RUN | `change/w6-10b-library`, `../offscreen-rpg-w6-10b-library` |
| W6-07 | T01 to T07 source built; migration `0012_rapid_mordo.sql`; native 17 new and 39 regression cases pass. Durable and Temporal suite NOT RUN | `change/w6-07-durable-execution`, `../offscreen-rpg-w6-07-durable-execution` |
| W6-09 | T01 to T07 built; `next build` passes. Browser and real-API behaviour NOT RUN | `change/w6-09-first-story-web`, `../offscreen-rpg-w6-09-first-story-web` |
| W6-10 | T01 to T06 built, including the opt-in Worker preview, apart from the held content views; migration `0013`. Redis ACL proof, independent preview review and native suite open. Dev stream corrections and metadata SQL witnesses (21/21) are on main with DWB-E3-01 (2026-12-09). T03a/T03b admitted-configuration and committed-publication-change metadata is on main at `69c6e1852` (nonfinal checkpoint, tested tree `4a6e2cd76`; native 34/34 on PG18.7); Planner-accepted M01/M02/L01 corrections (candidate `71cfce62c`) are on main at `8e8f34df84c893e5845afe47c974eae62e9d93a6`; W6-11 browser witness and held evidence open | `change/w6-10-workbench`, `../offscreen-rpg-w6-10-workbench` |
| W6-11 | Browser run 2026-12-07: 39 passed, 35 skipped, with the generated journey passing; scripted play works from the dev commands; fault, measurement and several revoke cases unwritten or not run. Workbench profile cases are on main with DWB-E3-01 (2026-12-09): 13 passed, 3 held | `change/w6-11-joint-qualification`, `../offscreen-rpg-w6-11-qualification` |
| [RH-MAINT-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--rh-maint-01-input-correctness/ISSUE.md) (repository maintenance, not a W6 Change) | Publisher containment joined `dc78030c0`; publisher tests 17/17 on the merged tree. Releases no W6 task or gate | Retired |

**Releases and holds:** keep up to four useful construction streams filled; combine adjacent small tasks; serialize actual shared writes, not Changes. Priority:

1. **W6-07:** attempt control, Workflow and Activities, `startAdmitted`, reconciliation, Worker composition. Held parts are the retrieval binding and served-effect capture (RH-04) and the decisions below; build around them.
2. **W6-08:** player controllers and API composition; the parts that call `startAdmitted` follow it.
3. **W6-09:** creation, launch recovery and app routes.
4. **W6-10 and W6-10b:** Workbench, catalogue, archive and remaining UI. Exact served-revision reads stay held on RH-04/H02.
5. **W6-11:** test authorship alongside construction; aggregate execution on the assembled tree.

**Owner decisions (2026-12-07):**
- **Synthetic funding is approved as a test-only source** through the existing `FundingPolicyProvider` seam in the API and Worker: explicitly enabled, `development-poc` only, scripted transport only, synthetic accounts and lanes, bounded published Usage policies. No bypass of payer verification, sponsorship, caps, reservation or settlement; no automatic sponsorship of ordinary accounts; incompatible configuration refuses startup; proof that it cannot authorize live dispatch.
- **The bounded player story view keeps its lock-free `REPEATABLE READ` membership check.** An authorized read in flight may use its snapshot; fresh requests must be denied (test owed). Mutation, financial, retrieval-settlement and inspection authority guarantees are unchanged.
- Prepare the reproducible local scripted environment with the existing launchers and run the browser qualification when its prerequisites exist. No second launcher framework, no real funding provider.
- Qualification priority: crash recovery, uncertain dispatch, publication recovery, authority and financial correctness. Private previews stay disabled until the preview review and the Redis ACL proof are complete.
- Real provider activation and deployment stay held.

**Open planner decisions (2026-12-07).** Each is recorded on its card; none stops unaffected work.

| Change | Decision |
| --- | --- |
| W6-07 (critical path) | RH-04 / WVW-R02 retrieval correction is on `main` `3876988b4` (2026-12-07 HOR baseline). W6-07 native Worker qualification and funded custody proof remain separately owned; integration branches should refresh from `main`, not from obsolete `implementation/domain-wave-v` wholesale |
| W6-07 (before T04) | A step refused `unresolved_effect` is failed and gets no further try, and one unknown cost blocks the lane for every player. Say what the writer loop does |
| W6-07 (before any live send) | The output cap is now sent as `max_tokens`, but routing does not set `require_parameters`; confirm the routed provider honours it |
| W6-07 / W6-08 | No funding provider exists, so funded admissions refuse; the development env generator, chart and e2e producer environment do not supply the story settings |
| W6-07 | DUR §6 states no reconciler behaviour for a `running` attempt whose workflow finished or a `sealed` attempt whose publish failed |
| W6-07 / W6-08 | Route, codec-key and object-storage parsing is duplicated between API and Worker and needs one package owner |
| W6-07 / W6-10 | Steps and effects are numbered separately, so there is no single per-attempt commit order for the developer timeline cursor (LWP §2) |
| W6-09 | Operations have no proof of non-admission, so a command that never arrived leaves its tab on Check status; T04 cannot use the story-play progress hook from the stories package |
| W6-07 | DUR keeps the digest of an erased step result; the T01 table check forbids it. Settle before that migration |
| W6-07 | A retry reuses the admission's `composition_digest`; after a cap, route or configuration change `bindAttempt` would refuse it |
| W6-06 / W6-07 | Any in-flight dispatch in a lane refuses other accounts' new operations, and auto-advance records it as `funding_unavailable` |
| W6-10b | The archive reads do not provide the PLIB §3 document list or return `edition` |
| W6-11 | The composition fixture role has no AuthN or Stories grants, so it cannot be the stack runtime role as written |
| W6-10 | "Designated user is the story creator" has no database mechanism, because `story` records no creator |

**Serialized writes:** `tables.ts`, migrations, manifests, lockfile, `app.module.ts`, `env.schema.ts`, `next.config.ts`, package exports, tooling and the refusal table, and heavy native resources. Preserve Change branch ownership, the RH-04 and funded or operational holds, and newer card receipts.

**Checks on the assembled main checkpoint** (deferred proof stays with each Change and W6-11):

| Check | Finding | Owner |
| --- | --- | --- |
| build, typecheck, unit tests | 79 of 79 turbo tasks pass (2026-12-07, assembled with migration 0013) | Each Change |
| Durable, HTTP and browser | PASS: durable happy and recovery cases (13), player HTTP (8), concurrent revocation (2), Redis ACL (3) and the browser journey, scripted and synthetically funded. Real process kill and several fault cases NOT RUN | Each Change; W6-11 |
| Turbo test inputs | `content/` is outside the `content-packages` and `story-play` test inputs, so a content-only edit can return a cached PASS | MONO |

**Migration numbers:** main carries 0000–0013 (`0012_rapid_mordo.sql` adds the step table and attempt execution columns; `0013_opposite_santa_claus.sql` the inspection tables). The migration stream is free; the next migration is generated from refreshed main. Numbers are never assigned by hand. W6-03, W6-05, W6-07b, W6-08, W6-09, W6-10b and W6-11 add no migration.

**UI-D01 coordination:** E2 is ratified at `4ea467e95dc4b5cf634dff8495df00d0def145e4` and commissioned; [current UI group](../../2026-12-10--ui-d01-frontend-foundation/implementation/EPIC.md) records its source and qualification. At frontend dispatch consume the actual ratified primitives present on the refreshed target, respecting outstanding UI adoption/qualification boundaries. Coordinate any shared primitive or required integration change with the UI owner; no Wave VI rewrite of the shared design system. Screen-specific components remain inside their feature packages. Independent component authorship does not wait for UI-wide acceptance; use the stable published primitives, not an unqualified alternative or duplicate primitive. UI-D01's remaining adoption and qualification remain its own obligations.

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

**Original commissioned dispatch set (historical, 2026-12-06):**
- W6-04 T01 → T02 → T03 → T04, with T05 in parallel and T06 after T01;
- W6-05;
- W6-07b;
- W6-03 T01–T03;
- W6-08 T01.

**Deferred** (recorded, not blocking): log or count concealed `corrupt` library reads; name the reader outcome that maps to 503. Current construction releases are in the schedule above.

## Collisions (serialize; not dependencies)

- **Migration stream.** Generate each migration from the joined target in join order, last, and never renumber by hand. The order is Wave V (0004, WVW-10 as 0005, then WVW-07 and WVW-08), then W6-04 (0008), W6-02 (0009), W6-01 (0010), W6-06, W6-07 and W6-10 (see the construction state).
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
- the Usage lane-concurrency selection, a successor to be commissioned (see [DUR §7.2](../durable-agent-execution/E2-CANDIDATE.md#72-failure-windows-and-the-usage-attempt-as-the-fence));
- a named operator runbook for lanes blocked by id-less attempts;
- the phase cap amounts (gap 5);
- production database role provisioning for the composed transactions: a per-column grant census for the runtime role over the Usage tables, chosen by the Usage owner with a security review. Migration `0001`, its ACL assertion and canon L43 stay unchanged until then; construction proofs use the disposable fixture role.

The paid-call wire proofs (C01, H01, H02) and the effect-id availability proof also need separate permission.
