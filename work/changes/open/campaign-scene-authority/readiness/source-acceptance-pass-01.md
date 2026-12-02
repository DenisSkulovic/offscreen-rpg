# **D04 E1 | Independent component source acceptance · Pass 01**

**Repository:** `DenisSkulovic/offscreen-rpg`\
**Target:** `implementation/campaign-scene-authority`\
**Review candidate:** `9a0f01037e6adde2a480fe803b50a35b861498f8`

## **1. Executive disposition**

# **SOURCE ACCEPTANCE BLOCKED**

Confirmed executable defects, not merely absent runtime evidence.

Architecture ratification

Retained

Original construction batch

20/20 joined

Native qualification admission

Blocked

Native qualification evidence

NOT RUN

Integration into main

Held

The original batch produced a substantial isolated component, but its construction completion must not be confused with correct realization of the selected contracts.

I have independently confirmed material defects in the closed fixture composition, opening input handling, transaction outcome classification and native runner. These justify a negative source acceptance verdict even before considering the missing scenario adapters.

**The appropriate route is focused corrective construction, not another architecture defense and not an immediate native execution attempt.**

## **2. Repository and authority verification**

| Item                      | Observed result                           |
| ------------------------- | ----------------------------------------- |
| Actual remote target      | Matches frozen candidate exactly          |
| Candidate-to-target drift | 0 commits, 0 changed files                |
| Readiness ancestry        | 117 commits ahead, 0 behind               |
| Commission                | All 20 original Changes, 47 task IDs      |
| Construction register     | All 20 recorded DONE, joined and archived |
| Review permissions        | Read-only                                 |
| Local worktree/index      | Unobservable                              |

Repository sources: [Frozen candidate](https://github.com/DenisSkulovic/offscreen-rpg/commit/9a0f01037e6adde2a480fe803b50a35b861498f8?utm_source=chatgpt.com) · [Construction register](https://github.com/DenisSkulovic/offscreen-rpg/blob/9a0f01037e6adde2a480fe803b50a35b861498f8/work/changes/open/campaign-scene-authority/README.md?utm_source=chatgpt.com) · [Independent readiness Pass 02](https://github.com/DenisSkulovic/offscreen-rpg/blob/9a0f01037e6adde2a480fe803b50a35b861498f8/work/changes/open/campaign-scene-authority/readiness/pass-02.md?utm_source=chatgpt.com).

The governing `AGENTS.md` and `CHATGPT.md` were retrieved from the actual target. The review retains the selected E1 architecture, the original readiness dispositions and the existing separation between source construction, native qualification, joint integration and owner acceptance.

## **3. Blocking findings**

I consolidate the failures into corrective ownership areas rather than reopening twenty completed Changes or commissioning dozens of small repairs.

File anchors below are relative to `packages/domain/campaign-authority/`, unless otherwise stated.

### **D04-SA-P01-C01 · Recovery capability custody is bypassable**

Critical · Kernel authority

**Executable anchors:**

- `src/server/service.ts:120–179`, `DriverService.publish`, `createDriverService`
- `src/server/publication.ts:170–200`, `publish`
- `src/server/recovery.ts:408–469`, `RecoveryClaim`, `burnRecoveryCapability`, `consumeRecoveryInTx`

The recovery module correctly implements a process-local capability table and synchronous one-use burning. However, the assembled driver service exposes publication with an optional **structural&#x20;**`RecoveryClaim`, rather than requiring the opaque capability and performing the burn internally.

The public driver closure forwards that claim directly into `publish`.

Required authority path

**Opaque capability**

Synchronous one-use burn

Authenticated, exact retained claim

Same-transaction publication and consumption

Actual additional entry path

Caller-provided structural claim

Publication transaction

The capability burn is not enforced at this entry boundary.

The retained-permit equality and recovery-origin checks are real safeguards, but they are insufficient. A registered recovery child possessing the matching retained permit can potentially construct a claim without possessing the live capability, or bypass the capability's preparing/observation-required state.

This undermines the distinction between knowing retained recovery facts and possessing current execution authority.

**Required closure discriminator:** The assembled service must take the opaque capability, burn it synchronously before transaction acquisition, and never accept a structural claim from its caller. Test forged claims, reconstructed claims after restart, concurrent preparation/finalization, unresolved preparation acknowledgement, failed final attempts and repeated final attempts against the actual assembled service.

Preserve the existing private consumption and final-fence machinery. An ordinary execution origin must remain unable to obtain recovery authority.

### **D04-SA-P01-C02 · Opening admission can commit a partial mutation on refusal**

Critical · Transaction integrity

**Executable anchor:** `src/server/opening-driver.ts:242–325`, `admitCore`.

The managed transaction callback contains ordinary refusal returns **after mutation has already started**.

In particular:

| Mutation already performed                       | Subsequent normally returned refusal  |
| ------------------------------------------------ | ------------------------------------- |
| Recovery permit consumption                      | `verifyOpening` returns non-OK        |
| Genesis root installation and campaign insertion | Illegal phase transition              |
| Operation association and capture update         | Stage planning or reservation refusal |
| Association and preceding writes                 | Stage persistence returns non-OK      |

A normally fulfilled transaction callback is not a rollback signal. Consequently, these paths can commit partial state while returning a refusal to the caller.

The database constraints cannot be relied upon to reject every incomplete business-level aggregate. A campaign and associated operation without the required stage, active slot or wake notice are precisely the partial states the selected atomic-admission contract prohibits.

This is not merely a missing fault-injection test. It is an executable control-flow defect.

**Required closure discriminator:** After the first mutation, every unsuccessful business outcome must abort the managed transaction through the established typed rollback mechanism. Verify every post-write refusal, including recovery consumption followed by preparation verification refusal. Check exact retained primary state, including absence of partial root/campaign/association/stage/notice changes and restoration of the reserved permit.

`decision.ts:218–245` already demonstrates the appropriate pattern: after charging, unsuccessful downstream mutation outcomes throw rather than return normally. Preserve that implementation approach.

### **D04-SA-P01-H01 · Authority facts and lock acquisition are not faithfully composed**

High · Kernel and fixture integration

**Executable anchors:**

- `test/fixture/composition.ts:118–160`, `loadCustody`
- `test/fixture/composition.ts:189–193`, `mountsOf`
- `src/server/service.ts:68–82`, `managed`
- `src/server/transitions.ts:168–208`, `rightsC`, `decideStart`, `decideBind`
- `src/server/transactions.ts:78–105`, context minting and validation

The following fixture facts are not actually established:

```
exactBinding: true,
deadlinePositive: true,
```

They are consumed by the kernel's eligibility predicates as authorization facts. They are not harmless diagnostic defaults.

Additionally, `mountsOf` obtains the custody row lock through `loadCustody` before acquiring the mount locks.

Selected order

Permission

Campaign / operation

Mounts

Custody

Actual composition

Permission

Campaign / operation

Custody

Mounts

The transition wrapper has a separate deficiency: it does not acquire the required mount locks before executing Start and Bind.

Concrete consequences:

- Start and Bind can evaluate positively despite missing validation of the captured mount epochs.
- A caller-supplied binding can become a nominally valid transaction context without establishing its equality to the actual retained binding.
- Deadline checks at context authentication do not establish that authority remains valid after subsequent lock waits and writes.
- The lock order required for integration is violated. I am not claiming a demonstrated deadlock: the common permission lock may serialize some isolated fixture paths.

**Required closure discriminator:** Derive exact authority facts from locked retained records. Validate the complete operation, campaign/head/view, stage, request, capture, original grants, current permissions and epochs. Apply the action-appropriate deadline fence. Separate read-only derivation of original mounts from custody locking. Exercise changed grants, crossed bindings, expired deadlines and both actual lock orders.

The correction must preserve the distinction between exact historical replay, evidence-only operations and fresh work. Do not apply a blanket current-write-permission requirement to late evidence.

### **D04-SA-P01-H02 · Transaction outcome classification is inconsistent**

High · Kernel transaction semantics

**Executable anchors:** `src/server/service.ts:65–82`, `Managed`, `managed`; comparison with `src/server/dispatch.ts`, `src/server/result.ts` and `src/server/recovery.ts`.

The assembled Start, Bind, late-Bind and Mark wrapper maps every unrecognized exception to:

```
{ status: 'rolled-back', failure: 'database' }
```

There is no commit-unknown alternative in its result union.

A lost COMMIT acknowledgement can therefore be presented as a confirmed rollback even when the mutation committed. The other component modules already recognize the managed transaction's ambiguous-commit category.

**Required closure discriminator:** Preserve confirmed rollback, confirmed commit and unresolved commit outcome as distinct outcomes. Exercise actual managed COMMIT failures before forwarding and after PostgreSQL commits, with exact primary observation. No automatic replay of a mutation or replacement identity may follow unresolved acknowledgement.

The underlying `transactions.ts` use of `retry: 'none'` is correct and should remain unchanged.

### **D04-SA-P01-H03 · Original execution and preadmission transition routes are incomplete**

High · Closed composition

**Executable anchors:**

- `test/fixture/origin.ts:78–79,105,138–143`
- `test/fixture/inputs.ts`, `driverOrigin`
- `src/server/opening-driver.ts:157–158`, `driveOpening`
- `src/server/transitions.ts:309–322`, `authenticate`
- `src/server/service.ts:68–79`, `managed`
- `test/fixture/composition.ts:118–127`

There are two independently consequential integration failures.

**Driver identity:** `registerDriver` registers a driver with `NO_SCOPE`. Authentication returns that registration's scope. Both `driveOpening` and transition authentication subsequently require exact operation scope.

The actual registered driver cannot satisfy the ordinary opening driver entrypoint. Start reservation encounters the same scope mismatch.

**Preadmission evidence:** `managed` requires an associated campaign and operation. `loadCustody` additionally requires a capture and an existing custody row.

However, the selected transition table explicitly includes preadmission events:

- `preparation-unavailable`
- `authority-denied`
- `unsupported-input`
- Applicable held and uncertain dispositions

Those paths must work while the original opening is still unassociated, without a campaign, capture or execution stage.

The pure transition table and `appendEvent` implementation acknowledge this distinction. The assembled service does not.

**Required closure discriminator:** Use one appropriately scoped trusted driver registration model, and provide the selected preadmission lock/load/mark route. Exercise an actual registered driver's opening and Start operations, then an original unassociated opening transitioning through its permitted held, uncertain and rejected outcomes. Confirm no fabricated campaign, stage, wake notice or campaign view increment.

### **D04-SA-P01-H04 · Opening selection, exact prompt preservation and recovery are incomplete**

High · Fixture semantics

**Executable anchors:**

- `test/fixture/authority.ts:177–198`, `scalarOk`, `parseOpening`
- `test/fixture/authority.ts:223–226`, `createSelectSetup`
- `test/fixture/opening.ts:73–113`, `premiseOf`, `deriveOpening`
- `src/server/opening-driver.ts:164–187`, original preparation
- `test/fixture/composition.ts:189–193,238–256`
- `src/server/recovery.ts:195–233`, opening recovery loading

| Contract                                | Actual realization                                    |
| --------------------------------------- | ----------------------------------------------------- |
| Four-element request tuple              | Corrected                                             |
| Exact original prompt and customPrompt  | Valid NUL rejected                                    |
| Unicode scalar-count limit              | Secondary validator counts UTF-16 code units          |
| Exact selected prepared catalogue D     | Shape checked, identity not established               |
| Original preparation mount revalidation | Missing from actual preparation route                 |
| Unassociated opening recovery           | Calls associated custody loader before opening loader |

The four-element tuple correction is valid and must be retained. There is no reason to revert to the former five-element interpretation.

The remaining input defect resides in the private fixture validator, not the public codec. Embedded NUL in a valid prompt is representable in escaped canonical JSON. Rejecting it at this secondary boundary changes the accepted product contract.

Prepared selection also accepts any structurally valid D for the known preset. `FIXTURE.md:24` requires the exact immutable catalogue reference. Hardcoded seed content does not establish that the submitted D identifies the selected prepared source.

Finally, the recovery opening path reaches `mountsOf`, which invokes the associated custody loader. That loader requires `rec.capture` and `fx_custody`, neither of which should exist for the original unassociated opening.

**Required closure discriminator:** Actual reserve, prepare, restart, verify and admit through both prompt and prepared variants. Preserve byte-exact full-range Unicode inputs, including NUL and customPrompt. Reject an individually crossed prepared D. Validate original mounted grant epochs before preparation. Demonstrate verified-only recovery of an obstructed unassociated opening using its original preparation and no new genesis allocation.

Recovery consumption must also be placed at the selected final authorization boundary, not performed before preparation verification as it currently is in `admitCore`. This correction belongs with C02.

### **D04-SA-P01-H05 · Completion, adoption and subsequent passage reads do not share an exact retained contract**

High · Core/fixture data integrity

This is a particularly important finding because it obstructs the minimum playable component loop.

**A. Completion receives the wrong row representation**

- `test/fixture/composition.ts:160`, `loadCustody`
- `src/server/result.ts:350–358`, `complete`
- `src/server/bounds.ts:30–42,110–120`, `orderedColumns`
- `src/server/rows.ts:40–73`, `OperationRecord`

Composition casts a decoded `OperationRecord` to `Row`. The decoded record contains `request`, `setup`, `capture` and other decoded objects, rather than the declared physical column names and scalar canonical/digest pairs.

`checkProspectiveRow('narrative_operation', ...)` validates the physical column inventory strictly.

The cast therefore does not merely weaken TypeScript safety. It supplies the wrong runtime shape to a mandatory completion check. An otherwise valid completion can fail before the result-chain mutation.

**B. Adoption does not fully establish retained identity**

- `test/fixture/adoption.ts`, `derive`, `adoptPrepared`
- `src/server/result.ts:521–540`, `adoptPrepared`
- `src/server/publication.ts:262–278`

The fixture selects a storage scope from a limited revision query rather than deriving it from the exact selected retained source. The kernel checks a number of valid canonical tuple correspondences, but does not independently bind all returned adoption references to the actual retained Prepared and Result row identities.

Digest equality must not substitute for an exact retained row reference.

**C. Publication and body reading compare different semantic objects**

- `src/server/publication.ts:277–278`
- `src/server/reads.ts:186–216`, `selectionOf`, `readBody`
- `test/fixture/composition.ts:345–365`, `readPassage`

What publication retains

**Passage reference**

`[selectedHandle, D]`

Later read

What the passage adapter returns

**Passage content**

`[title, paragraphs, prompt, choices]`

**Exact canonical equality cannot hold**

The stored passage field intentionally contains a reference, not prose, as specified by `PHYSICAL.md:50`. The body reader compares the returned content bytes to those reference bytes.

Additionally, `selectionOf` constructs an adoption reference using the scene ID rather than the actual independently allocated adoption ID.

The positive path is consequently broken even without concurrency or corruption: a successfully published scene cannot satisfy this exact body-read comparison.

**Required closure discriminator:** Implement the selected exact physical-row projection, adoption reference, immutable passage resolution and content-verification contract. Demonstrate the complete assembled positive path:

1

Admitted opening

2

Authentic Start and Bind

3

Completed result

4

Prepared publication

5

Atomic adoption and scene publication

6

Exact current passage read

7

Decision using the retained offer

8

Second publication and exact historical read

Include crossed storage scope, source member, adoption ID, Prepared ID, Result ID, title and revision negatives. The selected-member reference must remain distinct from the validated content bytes.

No new public DTO or codec change is necessary to correct these defects.

### **D04-SA-P01-H06 · Registered recovery-child and evidence custody are not closed**

High · Fixture custody

**Executable anchors:**

- `test/fixture/composition.ts:87–114`, `registerRecoveryChild`, `reap`, `recoveryRegistry`
- `test/fixture/composition.ts:163–174`, `classifyFrom`
- `test/fixture/composition.ts:258–261`, `allocatePermitId`
- `test/fixture/origin.ts:85–93,110–143`
- `src/server/recovery.ts:282–296`, `reserveRecovery`

There is a concrete circular dependency in permit allocation.

The parent registration records the expected permit ID. Subsequently, the reservation transaction calls `allocatePermitId`, which independently generates a new UUID. It then requires that newly generated ID to equal the previously registered permit ID.

No causal handoff of the reserved identity exists between these functions. The normal registration and reservation path cannot establish this equality.

There are further custody gaps:

- Launch verification searches a separate array of registration tuples instead of establishing the exact current child registration and live handle.
- Exit identity is represented by a comparatively coarse tuple, without carrying the complete launch/permit identity through the reaping boundary.
- The evidence adapter synthesizes some retained facts and an observation ID rather than obtaining all required observations from the actual classified source.
- The original execution role is not subjected to the same live-handle check as recovery execution. Evidence actions and fresh work therefore require explicit differentiation.

The operation-ID-plus-setup-digest representation is selected for an actual setup commitment. It is not interchangeable with operation-ID-plus-capture-digest in associated custody.

**Required closure discriminator:** Preallocate and retain the exact launch identity once. Bind the actual registered child, subject, permit, generation, purpose, scope and exit receipt through reservation and retirement. Confirm exact live capability issuance after a new confirmed COMMIT only. Prove alive, crossed, unrelated, unregistered and parent-loss cases using actual child handles.

Complete event classification from validated retained facts and genuine observations. A generated observation ID is not itself proof of the event category.

**Preserve:** The existing WeakMap-based origin identities, classified-event WeakSet, reserved-only retirement, two-generation limit and rejection of time/PID-only recovery are useful and correctly directed. They do not need replacement.

### **D04-SA-P01-H07 · Native qualification does not have an executable closed composition**

High · Qualification construction

**Executable anchors:**

- `test/native/publication.mjs:35,63–89`
- `test/native/custody.mjs:56,81–102`
- `test/native/admission.mjs:114–132,372,399–400,427–454,590–625`
- `test/native/faults.mjs`, `UNMAPPED_POINTS`
- `test/fixture/authority.ts`, mount authority operations

I independently checked both required adapter paths at the frozen SHA. Neither exists.

| Required implementation                          | Actual state       |
| ------------------------------------------------ | ------------------ |
| `publication-adapter.mjs`                        | Absent             |
| `custody-adapter.mjs`                            | Absent             |
| Exact original setup IDs for admission schedules | Underived          |
| Associated operation, capture and stage builders | Incomplete         |
| Actual published offer reader                    | Unimplemented      |
| Mount-epoch mutation writer                      | Absent             |
| Actual managed DB composition in admission child | Incorrect boundary |

The last issue deserves particular attention. `admission.mjs::childMain` constructs `composeFixture({ db: drizzle(pool), ... })`.

The authority transaction wrapper calls the repository's managed `Database.transaction(policy, callback)` contract. A raw Drizzle database is not that contract. Passing it directly also prevents qualification from establishing the repository-managed COMMIT outcome, timeout and connection-discard semantics.

The admission child registers its pool with the interceptor, but does not declare the transaction role required by `faults.mjs::onQuery` to match the selected fault.

Other concrete defects include:

- Opening submission in the child always uses `fx.actors.A`, even for schedules involving owner B.
- `storedOffer` explicitly refuses as underived. The preceding admitted-campaign helper does not establish a published scene and offer.
- Start, Bind and Mark require actual retained bindings and process-local origins. The current IPC input path does not construct those complete inputs.
- A pause after a preparation statement does not by itself separate preparation from final admission when the invoked driver executes both transactions.

These are not missing SQL receipts. They are missing executable prerequisites for obtaining those receipts.

**Required closure discriminator:** One shared test-only staging and diagnostic adapter over the actual assembled component and repository-managed database. Derive IDs from exact committed rows, construct the correct scoped actor/origin, register the actual pool before connection, declare transaction roles at the actual transaction boundary, and expose every required selected writer and immutable reader.

Do not insert synthetic rows to manufacture positive component states that the genuine use cases cannot reach.

### **D04-SA-P01-H08 · Native runner lacks bounded resource settlement and trustworthy execution provenance**

High · Qualification safety

**Executable anchors:**

- `test/native/run.mjs:48–67`, `loadScenarioModule`
- `test/native/run.mjs:81–85`, `withTimeout`
- `test/native/run.mjs:106–171`, `runGroup`
- `test/native/child.mjs:15–54,67–94`
- `test/native/faults.mjs`, `installFaultController`, `installPoolInterception`
- `test/native/target.mjs:74–75,96–100`

The selected target guard is substantially present. The problem is what happens after admission into the runner.

Actual timeout and cleanup path

Scenario starts

Scenario promise

Timeout rejects

Work may continue

Best-effort cleanup

Lease release without established global settlement

The timeout is implemented as `Promise.race`. Losing that race does not cancel the underlying work.

Cleanup attempts one available method per tracked resource. A successful `kill()` call is not a reaping receipt. Cleanup failures are swallowed, and the runner does not establish that all previously acquired clients, managed transactions, outstanding barriers and child processes have settled before releasing the lease.

The connection counter is also voluntary bookkeeping, rather than a complete acquisition inventory tied to actual pool and process ownership.

Other material deficiencies:

| Required property                 | Source gap                                                                                                                       |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| SHA/build-bound qualification     | Manifest hashes are shape validated and copied into the receipt, without establishing actual execution identity                  |
| Exact required scenario inventory | Nonempty unique scenario IDs accepted; exact required case set not enforced                                                      |
| Absolute time budget              | Group deadline starts after database setup                                                                                       |
| Child action cancellation         | Timer rejects the action promise without cancelling the underlying action                                                        |
| Connection failure cleanup        | A failure after acquiring a client but before returning its proxy can leave an acquired client outside normal release handling   |
| IPC custody                       | Initialization and connection material require a closed, validated bootstrap and exact child ownership                           |
| Fault-role establishment          | Declared roles and a limited observed prefix are insufficient to establish the actual selected managed transaction in every case |
| Final receipt                     | Successful scenario completion can survive an ignored resource-cleanup failure                                                   |

The protected manifest's credentials are appropriately hidden behind a WeakMap, but later child initialization reconstructs connection material. The correction must preserve credential custody across that handoff, avoid inherited unrelated secrets, and prevent connection material from entering receipts or error output.

**Required closure discriminator:** Bind qualification to actual source/build identity before mutation. Establish a single owned acquisition inventory, a no-new-work fence, bounded cancellation, actual child exit/reaping, transaction and connection settlement, and cleanup-failure propagation.

Include offline functional regressions in which an actual pending acquisition or action continuation resumes after cancellation. It must not open new work or mutate state.

The final receipt cannot be complete until the actual required cleanup obligations have been satisfied.

The fixed advisory lease, literal loopback guard and owner-operated disposable database model remain accepted design decisions.

### **D04-SA-P01-H09 · Native schedule completion is not equivalent to the required proof matrix**

High · Evidence integrity

**Executable anchors:**

- `test/native/admission.mjs`, A-series functions
- `test/native/publication.mjs:197–615`, B-series functions
- `test/native/custody.mjs:211–851`, C-series functions
- `test/native/faults.mjs:742–792,970–1074`
- [Group PROOF.md, §§2–5](https://github.com/DenisSkulovic/offscreen-rpg/blob/9a0f01037e6adde2a480fe803b50a35b861498f8/work/changes/open/campaign-scene-authority/PROOF.md?utm_source=chatgpt.com)

The scenario modules contain substantial useful scheduling work. Nevertheless, their current success conditions do not establish all of the selected discriminators.

Two particularly clear examples are **B07 and C06**.

B07 catches `unmapped-point` for mount-epoch cases, then requires exactly two proved variants. These are the permission variants, not the complete required mount-revocation proof.

C06 similarly accepts a successful mount-lock observation while recording missing mount mutation variants. Its ABA variant remains explicitly unproved even if a mount mapping is supplied.

The runner then treats any fulfilled scenario result as passed.

This creates a real false-positive qualification path once the absent adapters are implemented.

**Required closure discriminator:** Establish exact expected scenario, variant, transaction-role and physical-write occurrence inventories. Every mandatory entry must have a successful discriminator. Missing mappings, missing variants, ambiguous observations, extra occurrences and unproved outcomes must fail the group, not appear inside an otherwise successful result.

## **4. Native scenario-by-scenario disposition**

Scheduled native cases

# **46**

Native cases actually qualified

# **0**

Admission · A01–A14

14 NOT RUN

Publication · B01–B14

14 NOT RUN

Custody · C01–C18

18 NOT RUN

46 scenario IDs, excluding their numerous required variants and physical fault occurrences. This is a source-review inventory, not an execution result.

The following records the corrective requirements by scenario. The common blockers in H01–H09 apply throughout; this table does not imply the remaining parts of each scenario are independently accepted.

### **Admission · P02/P03**

| Case | Required corrective discriminator                                                                                                                                |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01  | Complete real upgrade/fresh catalog verification, scoped FK/check/index predicates and invalid-shape rollback controls. Names and counts alone are insufficient. |
| A02  | Actual owner-lock waiter and blocker identities, both winner orders, exact replay and conflict; correct owner-B actor.                                           |
| A03  | Full-range prompt/prepared input and unauthorized/manifest negatives. Exact charge and reservation without admission.                                            |
| A04  | Actual managed reserve COMMIT categories and primary outcomes, not raw Drizzle transaction behavior.                                                             |
| A05  | Stored setup-derived library ID, both driver orders, restart retention, every physical preparation write and grant epoch ABA.                                    |
| A06  | Stored root/campaign IDs, genuine separation of preparation and admission, every final write and refusal rollback.                                               |
| A07  | Correctly isolated admission COMMIT ambiguity, exact original capture/stage/notice observation.                                                                  |
| A08  | Actual associated custody and registered Start/Bind/Mark inputs. Both race orders and late-bind evidence-only behavior.                                          |
| A09  | Begin from an actually published offer. Both choice-race orders with winner/loser state and write counts.                                                        |
| A10  | Actual head advancement, cross-campaign and cross-kind key conflicts, original receipt replay.                                                                   |
| A11  | Real wrong-choice/profile/grant/active-slot/sequence/budget refusal builders, without charging.                                                                  |
| A12  | Authentic terminal rejection retaining the consumed choice slot. No replacement operation.                                                                       |
| A13  | Actual permission mutation and exact published body read, with current `canChoose` re-evaluation.                                                                |
| A14  | All selected read routes and stable opening discovery/cursor behavior, not a substituted `readCurrent` invocation.                                               |

A01's existing upgrade-prefix machinery in `database.mjs::applySelectedHistory` is useful. Preserve its real sentinel and ledger work while completing the missing catalog and invalid-shape controls.

### **Publication · P04/P05**

| Case | Required corrective discriminator                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B01  | Actual completion, preparation and publication through assembled ports, exact retained root/member/scene/receipt.                                                   |
| B02  | Every actual physical write occurrence, both fact variants and both publication authority routes. Exact rollback state.                                             |
| B03  | Actual before/after-forwarded COMMIT, managed category, discard and primary outcome.                                                                                |
| B04  | Each independently crossed binding and foreign transaction refused before mutation.                                                                                 |
| B05  | Actual terminal fence preventing fresh completion after reopen.                                                                                                     |
| B06  | Recovery preparation on the original live child/capability, both unknown-COMMIT branches, exact observation, no capability reconstruction.                          |
| B07  | Mandatory mount revoke/regrant races, actual mount-epoch writer and historical receipt distinction. Remove partial-success condition.                               |
| B08  | Actual expiry while blocked and after writes, still-live preparation rollback, explicit preparation retry, local prep/final exclusion and crossed capability cases. |
| B09  | Three actual publications with local source selection, exact fact and immutable earlier history.                                                                    |
| B10  | Same through exact mounted source, member and grant identities.                                                                                                     |
| B11  | Caretaker and reference-only alternatives with zero invented fact writes.                                                                                           |
| B12  | Independently crossed retained source fields before completion and adoption.                                                                                        |
| B13  | Genuine first read-only selector COMMIT barrier, another client's head advance, final unavailable response and no read mutation.                                    |
| B14  | Exact owner-scoped cursor, tie, limit+1 and invalid/foreign cursor controls.                                                                                        |

The most significant B06/B08 issue is continuity of the actual live recovery capability across multiple actions. Separate one-action fork-and-exit children cannot be substituted for an original live child retaining process-local capability state.

### **Custody · P06/P07**

| Case | Required corrective discriminator                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C01  | Actual Invocation, Dispatch and Settlement through the assembled managed path; distinct exact retained identities.                                      |
| C02  | Unknown reservation COMMIT, both primary outcomes, no token issuance or reissue.                                                                        |
| C03  | Unknown Dispatch COMMIT, actual committed effect count, no repeated effect.                                                                             |
| C04  | Actual post-write rollback with burned capability and zero committed Dispatch.                                                                          |
| C05  | Both owner-revocation orders and epoch ABA, with exact waiter/blocker evidence.                                                                         |
| C06  | Actual mount mutation, both race orders and revoke/regrant ABA. No partial-success receipt.                                                             |
| C07  | Authentic classified uncertainty versus dispatch, both orders.                                                                                          |
| C08  | Actual terminal fence versus dispatch, followed only by eligible exact settlement or undispatched closure.                                              |
| C09  | Actual expiry during a real lock wait and after Dispatch write.                                                                                         |
| C10  | Individual crossed retained subjects, origins and events; exact evidence-only replay versus changed input.                                              |
| C11  | Authentic late evidence after revoke/fence without private output, fresh run or unauthorized version change.                                            |
| C12  | Classified mark sequence, exact latest replay and legal held-to-uncertain transition.                                                                   |
| C13  | Exact registered child and permit identity through actual exit and retirement; alive-child and crossed receipt denial.                                  |
| C14  | Unknown reservation outcomes and genuine parent-loss custody, with no reconstructed token.                                                              |
| C15  | Exact retired generation-1 custody before generation 2; no third generation.                                                                            |
| C16  | Actual final authorization expiry and verified-only opening preparation, cross-checked against the publication prep proof.                              |
| C17  | Final one-use burn versus non-consuming preparation; rollback after every actual final write and both COMMIT ambiguity branches.                        |
| C18  | Actual whole-run resource settlement, isolation and retained evidence after cleanup, not only adapter-reported closure while the runner remains active. |

### **Fault-interception assessment**

The existing interceptor distinguishes before-forward and after-forward COMMIT modes in executable code. The latter actually forwards COMMIT and checks the resulting command tag before simulating acknowledgement loss.

That mechanism should be preserved. It is better than substituting a generic thrown error for both outcomes.

The remaining qualification deficiencies concern the connection to the real managed transaction path and the completeness of its evidence:

- Exact actual transaction role must be established.
- Each physical occurrence must be distinguished from alternative SQL-signature variants.
- A blocker must be the exact registered competing backend, not merely an arbitrary backend observed waiting.
- Expiry must cross before the final authorization clock sample, not merely after a clock query has already returned.
- The classified managed outcome and primary observation must both be retained.
- Mandatory no-injection cases must establish their selected zero-write or exact-write trace, rather than depending upon reaching an unrelated barrier.

These are correlated harness corrections, not separate architecture decisions.

## **5. Permanent schema and migration**

Retain provisional schema

I inspected the actual generated migration:

[0025_campaign_authority_e1.sql](https://github.com/DenisSkulovic/offscreen-rpg/blob/9a0f01037e6adde2a480fe803b50a35b861498f8/packages/db/migrations/0025_campaign_authority_e1.sql?utm_source=chatgpt.com)

| Property                              | Source disposition |
| ------------------------------------- | ------------------ |
| Permanent narrative relations         | Exactly three      |
| Owner/client-key uniqueness           | Present            |
| Campaign/base-sequence uniqueness     | Present            |
| Reserved scene and mission uniqueness | Present            |
| Scoped foreign keys                   | Present            |
| Association and capture pairing       | Present            |
| Published scene/sequence binding      | Present            |
| Phase and obstruction checks          | Present            |
| Scene sequence bounds                 | Present            |
| Canonical text/digest pair checks     | Present            |
| Opening collection index              | Present            |
| Native constraint behavior            | NOT RUN            |

The schema includes the selected important structural protections. I have not established a new reason to redesign its permanent relations.

However, the schema does not and cannot substitute for application-level atomicity and exact retained-reference validation. In particular, it does not close C02.

### **Row-bound disposition**

| Retained object     | Selected whole-row bound |
| ------------------- | ------------------------ |
| Narrative operation | 1 MiB                    |
| Narrative scene     | 128 KiB                  |
| Fixture opening     | 512 KiB                  |
| Fixture custody     | 192 KiB                  |
| Fixture event       | 4 KiB                    |

The fixture custody bound includes the complete future retained evidence and both recovery slots, not merely currently populated canonical fields.

Corrective construction must establish exact scalar row projections and prospective additions at their actual mutation boundaries. The pure bound arithmetic and existing tested predicates remain reusable; the decoded-record cast in H05 does not.

### **Migration identity**

Observed journal succession

**0024_terminal_player_auth**

Existing isolated prefix

**0025_campaign_authority_e1**

Provisional D04 migration

Actual migration Git blob

`100402487a29ac5dcebdfa458f1c797c8ad038dc`

Actual journal Git blob

`2fb4a54e9f86701b330de3a528836f05c226e5f2`

The actual journal contains index 25 with timestamp `1796219210926`, matching the archived Change 05 receipt.

The migration remains **provisional**, exactly as selected.

Canonical reconciliation on the actual integration prefix belongs to the authorized migration integration custodian. Reconciliation must preserve existing history, independently verify the final generated SQL/snapshot/journal identity, and repeat affected native qualification when migration bytes change.

No migration regeneration or execution is authorized by this verdict.

## **6. Portable proof and cross-target impact**

**The public codec evidence survives this acceptance failure.**

I independently retrieved all five public source blobs from both the frozen D04 candidate and the current D07 implementation branch and compared them against the early P01 receipt.

| Public codec  | Git blob prefix | D04 / D07 / early receipt |
| ------------- | --------------- | ------------------------- |
| `identity.ts` | `367e5d4b`      | Identical                 |
| `commands.ts` | `a9b7ff56`      | Identical                 |
| `receipts.ts` | `13f5252d`      | Identical                 |
| `scene.ts`    | `177086cc`      | Identical                 |
| `index.ts`    | `52c143da`      | Identical                 |

### **Reusable recorded offline evidence**

Early portable P01

32/32

Full component test receipt

81/81

Migration test suites

20/20

Module-graph tests

37/37

Fault controller offline tests

17/17

Historical recorded results at their respective tested candidates. Not rerun during this independent review. Suites overlap and must not be added into one aggregate test count.

The full module-graph command retains its pre-existing failure concerning `packages/story-engine/src/campaign/action-executions.ts:44`. The recorded delta established no new graph errors, warnings, mismatches or cycles. This is not a whole-graph PASS.

Sources: [Early portable receipt](https://github.com/DenisSkulovic/offscreen-rpg/blob/9a0f01037e6adde2a480fe803b50a35b861498f8/work/changes/open/campaign-scene-authority/PORTABLE-P01-RECEIPT.md?utm_source=chatgpt.com), archived Changes 16–18 and the group register.

### **Cross-target decision**

**D04**

Corrective work

**D07**

Preserve codecs

**D09**

Retain seam

**Identical portable public contract**

Freeze the five existing blobs

No finding in this review requires a change to any of the five public codec files.

The NUL defect, incorrect passage comparison, origin registration and recovery problems reside in private server or fixture paths.

**Do not invalidate D07's unaffected codec-dependent work.** This does not constitute new acceptance of D07's entire component or authority to activate real D04 bindings.

If later corrective construction establishes an indispensable public contract change, that is a cross-target planner stop requiring exact affected consumer analysis and repeated relevant portable proof. I see no present justification for it.

## **7. Medium/Low findings and permanent owners**

These should not create standalone corrective cycles.

| ID  | Severity | Finding                                                                                                                                                   | Permanent owner                      |
| --- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| M01 | Medium   | Unconditional campaign view increment under the held lock does not explicitly establish expected version and max-version refusal.                         | D04 transition/CAS owner             |
| M02 | Medium   | Redundant throwing `ComponentPorts` methods leave a misleading second mutation surface.                                                                   | D04 closed-composition owner         |
| M03 | Medium   | Typed managed transaction failure unwrapping requires consistent classification without raw exception disclosure.                                         | D04 transaction owner / DB boundary  |
| M04 | Medium   | Receipt disclosure helper needs explicit selected historical disclosure semantics rather than relying solely on its approximate current-owner-read check. | D04 publication/read authority owner |
| L01 | Low      | Stale worker comments describe gaps or future work that no longer accurately reflect joined implementation.                                               | D04 documentation owner              |
| L02 | Low      | Native diagnostic query assumptions and source-signature documentation need reconciliation with the actual executable writer inventory.                   | D04 native qualification owner       |

M01 requires particular care: an increment protected by a real campaign lock is not automatically a lost-update race. The remaining issue is the selected exact version/headroom contract.

Likewise, an unused throwing method is not independently a runtime blocker when the actual selected mutation is implemented through a valid store interface.

The active-path defects identified in the blocking findings are different. They cannot be deferred simply by labelling their adapters redundant.

## **8. Deferred real-joint obligations**

The following are legitimate deferred boundaries, not reasons to reopen the isolated E1 architecture.

| Obligation                                                               | Permanent ownership                      |
| ------------------------------------------------------------------------ | ---------------------------------------- |
| Real document/library selected-member adoption and historical resolution | D02/D04 joint boundary                   |
| Real durable execution origin, custody and lifecycle mapping             | D06/D04 joint boundary                   |
| Actual storyteller source/policy and creative permission mapping         | D05/D04 joint boundary                   |
| Authenticated API exposure and actor/deadline propagation                | D08/D04 joint boundary                   |
| Playable application integration                                         | D07                                      |
| Operation admission/delivery and external orchestration                  | D09                                      |
| Canonical migration reconciliation                                       | Integration custodian                    |
| Actual native and release qualification                                  | Authorized acceptance/verification owner |

The fixture must faithfully realize its own selected isolated contracts. It must not pretend to fulfill these real-joint obligations, and the deferred joint obligations cannot excuse the isolated fixture's broken execution path.

## **9. Recommended corrective construction structure**

**Two Critical and nine High consolidated findings.**

I recommend four sequential corrective ownership groups. These are proposed planning boundaries, not commissioned Changes or implementation packets.

**1**

**Authority, transaction and recovery integrity**

C01, C02, H01, H02, H03

Close capability entrypoints, partial-commit paths, binding/lock/deadline facts, registered origins and preadmission transitions.

**2**

**Exact isolated component loop**

H04, H05, H06

Opening input and original preparation, result bounds, adoption/read identity and registered recovery-child evidence.

**3**

**Shared native qualification machinery**

H07, H08

Actual managed DB composition, missing staging adapters, mount writer, role interception, source/build provenance and bounded cleanup.

**4**

**Complete native schedules**

H09 and all affected scenario discriminators

Complete and reconcile A/B/C variants against the actual joined writers, with no skipped proof and explicit admission criteria.

I would not commission all four simultaneously. The native adapters and exact scenario schedules depend upon settled component contracts. Constructing them prematurely is likely to repeat the integration gaps already recorded in Changes 18–20.

The measurable intermediate milestone after corrective group 2 should be **an executable, closed isolated component loop with truthful authority and transaction semantics**, not another pile of independent pure predicates.

After groups 3 and 4, perform focused independent corrective source acceptance against these findings. Only then consider separately authorized native qualification.

## **10. Final gate disposition**

| Gate                                         | Verdict                             |
| -------------------------------------------- | ----------------------------------- |
| Architecture                                 | **Retained**                        |
| Readiness dispositions                       | Retained as historical decisions    |
| Original twenty Change joins                 | Retained                            |
| Portable public codec source                 | Accepted at preserved scope         |
| P01 offline evidence                         | Reusable; affected checks to repeat |
| P02 migration/admission qualification        | NOT RUN                             |
| P03 contention/admission qualification       | NOT RUN                             |
| P04 publication qualification                | NOT RUN                             |
| P05 historical membership qualification      | NOT RUN                             |
| P06 execution/recovery custody qualification | NOT RUN                             |
| P07 native isolation/closure                 | NOT RUN                             |
| Independent component source acceptance      | **BLOCKED**                         |
| Native qualification admission               | **DENIED**                          |
| Main integration                             | **HOLD**                            |
| Owner acceptance                             | Not requested or issued             |

### **Review scope and limitations**

This verdict is based on the frozen executable source, governing repository instructions, group register, selected contracts, relevant archived receipts and independently retrieved repository blobs.

I did not execute tests, inspect a local worktree, observe actual PostgreSQL behavior or reproduce the failure paths natively. The native scenario assessment identifies source-proven omissions, inconsistencies and required discriminators; it does not certify every unaffected SQL signature or physical occurrence. Those must be reconciled in the corrective qualification machinery.

The severity consolidation and four proposed corrective ownership groups are my review judgments, rather than new owner-ratified decisions.

No repository modification, provider call, native execution, migration generation, deployment, merge or owner ratification was performed. This verdict is returned here and has not been persisted into the repository.

**Final independent verdict: D04-SA-P01 — SOURCE ACCEPTANCE BLOCKED.**

Bound to `9a0f01037e6adde2a480fe803b50a35b861498f8`.

Retain the architecture, public codecs, unaffected source and valid offline evidence. Return the isolated component to focused corrective planning. Do not admit native qualification on the present candidate.

The important distinction is that D04 is not architecturally lost. It has substantial constructed parts. But the assembled component currently fails at several of the very boundaries it was designed to protect. Closing those boundaries is the next legitimate milestone.
