# **FPC-D07/D09 E1 | Independent architecture review | Pass 02**

**Scope:** D07D09-H01, local command recovery and exclusion lifecycle.

## **1. Review custody**

Ancestry verified

Read-only

Corrected architecture candidate

`c99b1b9de7904223deac1933db0b3df909f80112`

| Parameter                   | Verified disposition          |
| --------------------------- | ----------------------------- |
| Repository                  | `DenisSkulovic/offscreen-rpg` |
| Integration branch          | `main`                        |
| Original candidate ancestry | Verified, 3 ahead / 0 behind  |
| Corrected candidate on main | Verified                      |
| Subsequent drift            | D04 committee record only     |
| Persisted Pass 01           | Retrieved                     |
| Local worktree              | Unobserved                    |
| Native execution            | NOT RUN                       |

[Corrected candidate](https://github.com/DenisSkulovic/offscreen-rpg/tree/c99b1b9de7904223deac1933db0b3df909f80112?utm_source=chatgpt.com) · [Persisted Pass 01](https://github.com/DenisSkulovic/offscreen-rpg/blob/c99b1b9de7904223deac1933db0b3df909f80112/work/designs/open/playable-campaign-integration/committee/pass-01.md?utm_source=chatgpt.com) · [Observed main HEAD](https://github.com/DenisSkulovic/offscreen-rpg/commit/63b593469dcb47fbbb4962308df94767f7e1c618?utm_source=chatgpt.com)

There is no ancestry or candidate-drift blocker. The intervening commit does not modify the D07/D09 recovery contracts.

## **2. Final architecture verdict**

# **DEFENDED**

D07/D09 selected application-edge architecture

Critical

# **0**

High

# **0**

Medium

# **3**

Low

# **0**

D07D09-H01

CLOSED

Additional corrective architecture pass

**Not required**

Eligible for scoped owner ratification

**Yes**

Real M1 composition

HELD

The correction resolves the original architectural defect without weakening durable operation identity, authorization, idempotency or transaction integrity.

The decisive improvement is that **an unresolved server outcome no longer necessarily implies indefinite local command exclusion.** The browser can release its own retry restriction without making any assertion about what the server has committed.

No new Critical or High finding was identified within the reviewed scope.

## **3. H01 closure analysis**

### **3.1 The corrected ownership model**

The design now explicitly separates three independent lifetimes.

**Browser transport flight**

In memory

Tracks the actual started client operation until settlement.

Authority: exact flight token and command owner.

**Local recovery pointer**

sessionStorage

Controls retry availability, observation and local exclusion.

Authority: viewer, capture, generation and record revision.

**Durable campaign operation**

D04 / PostgreSQL

Owns admission, execution disposition and committed outcome.

Authority: domain transactions and durable evidence.

Ending or changing one lifetime does not establish settlement of another.

This is the correct separation. None of these responsibilities requires a new server component, cancellation endpoint or durable operation ledger.

### **3.2 Complete local recovery lifecycle**

Expiry disables retry. It does not cancel the operation or automatically delete its pointer.

The irreversible `retry → watch` transition is particularly important. It prevents abandoned original intent from silently becoming executable again.

The player may continue observing the original operation while establishing a genuinely distinct intent.

**Owning evidence:** [TRANSPORT-CLIENT.md §3, lines 39–59](https://github.com/DenisSkulovic/offscreen-rpg/blob/c99b1b9de7904223deac1933db0b3df909f80112/work/designs/open/playable-campaign-integration/TRANSPORT-CLIENT.md?utm_source=chatgpt.com#L39-L59). The [physical integration contract, line 27](https://github.com/DenisSkulovic/offscreen-rpg/blob/c99b1b9de7904223deac1933db0b3df909f80112/work/designs/open/playable-campaign-integration/PHYSICAL-INTEGRATION.md?utm_source=chatgpt.com#L27) now delegates to this single owner rather than maintaining a competing recovery contract.

## **4. Original counterexample reconciliation**

**Busy refusal, reload, missing body**

Explicit release remains available without successful network observation.

Closed

**404 followed by delayed admission**

Original identity retained in watch; durable absence never inferred.

Closed

**Explicitly different opening**

Separate Create action, fresh key, explicit duplicate-campaign warning.

Closed

**Decision without admitted operation**

Release followed by fresh authorized current read.

Closed

**Pointer expiry**

Retry forbidden; explicit release and forget remain available.

Closed

**Full or corrupt storage**

Bounded disposal or exact guarded reset.

Closed

**Obsolete asynchronous callback**

Generation, revision, capture and flight-token fencing.

Closed

**Owner changes during recovery**

Obsolete capture cannot mutate storage, render or navigate.

Closed

**Original closure obligations**

# **8/8**

Independent contract-level assessment, not executed runtime tests.

The original deadlock is no longer present in the selected contract.

## **5. Independent adversarial challenge**

### **5.1 Delayed admission versus new intent**

The most consequential race remains possible by design: the original request may commit after the player releases its local exclusion.

Adversarial decision-admission schedule. The fresh browser read is advisory; the transaction remains authoritative.

For an opening, both operations may legitimately create campaigns. The corrected contract acknowledges this explicitly and requires separate informed user intent.

For a decision, the competing requests remain subject to D04's authoritative head, active-slot, consumed-base and current permission checks.

This is supported by the actual corrected [D04 PLAYER-SEAM.md, lines 35–39 and 64](https://github.com/DenisSkulovic/offscreen-rpg/blob/c99b1b9de7904223deac1933db0b3df909f80112/work/designs/open/campaign-scene-authority/PLAYER-SEAM.md?utm_source=chatgpt.com#L35-L64).

**Judgment:** sound. The browser does not attempt to provide distributed exactly-once semantics.

### **5.2 Storage custody**

Maximum entries

# **8**

Envelope limit

# **8,192**

UTF-16 units

Retry window

# **24h**

Persisted: bounded operation identity, correlation and recovery metadata.

Not persisted: prompt, original command body, credentials, grants or results.

I challenged partial storage success, failed readback, duplicate entries, oversized corruption, reset while work remains active, and replacement of a record during asynchronous observation.

The selected contract has sufficient decisions for each case:

| Failure                          | Selected safe behavior                               |
| -------------------------------- | ---------------------------------------------------- |
| Write succeeds, readback fails   | No dispatch; explicit recovery                       |
| Fetch throws after invocation    | Outcome remains unknown                              |
| Store full of unknown operations | Explicit disposal; no automatic eviction             |
| Corrupt envelope                 | Guarded viewer-specific reset                        |
| Storage prohibited               | Commands disabled; authorized reads remain available |
| Clock invalid or expired         | Original resend prohibited                           |
| Other tab changes durable state  | D04 independently serializes admission               |

Failing closed when browser storage is unavailable is a deliberate availability trade-off, not an unresolved architectural defect. A volatile-only fallback would weaken the selected recovery guarantee.

The design also correctly avoids claiming atomic cross-tab storage CAS. Local revision fencing is not a distributed mutex.

### **5.3 Obsolete callback fencing**

Independent custody checks for an asynchronous completion

Exact active OwnerCapture and viewer



Current view / command generation



Matching store generation



Matching operation key and expected record revision



Matching flight token where applicable



**Permitted scoped update**

I inspected the actual [`OwnerFence::assertCurrent`, `suspend`, `resumeSame` and `retire`](https://github.com/DenisSkulovic/offscreen-rpg/blob/50a387965d79e7053b0cd9246d6b26731f05b4e1/apps/web/src/shared/api/web-owner.ts?utm_source=chatgpt.com#L88-L148) source.

The selected design is compatible with its existing activation identity and retirement model.

I also inspected the relevant existing PX [`resource-read-authority.ts`](https://github.com/DenisSkulovic/offscreen-rpg/blob/f7c96339/apps/web/src/shared/api/resource-read-authority.ts?utm_source=chatgpt.com) epoch and read-issue mechanisms. Fresh post-release decision eligibility belongs within that resource authority rather than a second independent cache.

The following adversarial cases are adequately addressed at contract level:

| Schedule                                                                  | Result                                                |
| ------------------------------------------------------------------------- | ----------------------------------------------------- |
| Old callback arrives after release to watch                               | Prior record revision invalid                         |
| Old callback arrives after reset                                          | Prior store generation invalid                        |
| Old owner completes after reactivation                                    | Prior activation invalid                              |
| Old flight settles after newer flight begins                              | Compare-release refuses newer token                   |
| Current GET issued before release completes afterward                     | Cannot establish post-release eligibility             |
| Verified terminal receipt arrives while transport cleanup remains pending | Storage cleanup cannot release the independent flight |

**Judgment:** no new ownership contradiction or unresolved material concurrency decision.

## **6. Specimen assessment**

[specimens/pointer-custody.mjs](https://github.com/DenisSkulovic/offscreen-rpg/blob/c99b1b9de7904223deac1933db0b3df909f80112/work/designs/open/playable-campaign-integration/specimens/pointer-custody.mjs?utm_source=chatgpt.com)

Discriminator tests inspected

# **15**

Author-reported results

# **15/15 PASS**

Independent source inspection

Independent execution

NOT RUN

Actual browser/storage qualification

NOT RUN

The specimen meaningfully discriminates the corrected lifecycle from the original defective contract. It tests recovery availability, identity retention, explicit intent separation, expiry, capacity, reset, owner invalidation and flight-token replacement.

However, its abstraction has identifiable limits:

| Model simplification                      | Required actual proof                                           |
| ----------------------------------------- | --------------------------------------------------------------- |
| Boolean storage validity and availability | Real parsing, exceptions and failed write readback              |
| Numeric generation and revision           | Exact UUID/schema validation and compare custody                |
| Boolean current-read eligibility          | Issue-time fencing and crossed asynchronous completion          |
| Direct terminal transition                | Correlated, authorized receipt decoding and monotonicity        |
| In-memory flight tracking                 | Actual fetch/body settlement across suspension and reactivation |

In particular, the model's `readCurrent()` method cannot independently prove that an asynchronous GET issued before release is rejected afterward.

That is a real limitation of the specimen, but **not a missing architectural decision**: the normative contract explicitly requires a post-release issued read and the current resource gate. Actual proof is already assigned in `TRANSPORT-CLIENT.md §4` and `AUTHOR-DEFENSE.md §5`.

No further specimen-driven architecture correction is required.

## **7. Preserved dispositions**

| Scope                                  | Final disposition        |
| -------------------------------------- | ------------------------ |
| D09 bounded operation transport        | DEFENDED                 |
| Closed seven-route family              | DEFENDED                 |
| Shared host and request custody        | DEFENDED                 |
| D07 presentation and read architecture | DEFENDED                 |
| D07 local command recovery             | **DEFENDED, H01 closed** |
| Worker-hosted composition direction    | DEFENDED                 |
| Real authority and execution adapters  | DESIGN / EVIDENCE-GATED  |
| Complete M1 qualification              | HELD                     |
| Standalone D09 production component    | Not justified            |

The correction does not introduce another service, durable state authority, generic dispatcher, persistent query cache, background scheduler or public cancellation capability.

The previously selected economical architecture remains intact.

### **Deferred findings**

| Finding                                             | Disposition | Durable owner                      |
| --------------------------------------------------- | ----------- | ---------------------------------- |
| D07D09-M01: distributed normative reading route     | Deferred    | D07/D09 designer                   |
| D07D09-M02: cross-projection receipt reconciliation | Deferred    | D07 client / QueryClient authority |
| D07D09-M03: historical specimen versus final ABI    | Deferred    | D09 transport qualification        |

All three remain Medium and nonblocking. M01 is partially improved by consolidating recovery semantics into one owning section; its broader disposition is unchanged.

## **8. Real M1 composition remains gated**

**D07/D09 edge architecture**

Independent architecture defense complete



**Real composition prerequisites**

**D04**

Real authority, preparation driver and dispatch custody

**D02 / D01**

Exact full-range premise, recovery and adoption

**D05 / Core**

Actual mission and provider-free model binding

**D06**

Versioned preparation, Run/result and publication custody

**D08 / PX**

Accepted source, owner/resource gates and native host



**Real playable M1 qualification**

Full-range opening, two continuations, reload and history

HELD

The favorable architecture verdict does not waive any actual composition obligation. The subsequently recorded D04 committee verdict is separate evidence and is not absorbed into this review.

No synthetic route, reduced prompt range, fabricated authority or isolated execution fixture may substitute for the promised real M1 journey.

Funded inference, M2/M3, prepared catalogue activation and public cutover retain their separate gates.

## **9. Review limitations and custody**

| Evidence or activity             | Status             |
| -------------------------------- | ------------------ |
| Current repository instructions  | Inspected          |
| Corrected candidate and ancestry | Verified           |
| Persisted independent Pass 01    | Inspected          |
| Corrected owning contracts       | Inspected          |
| Author defense                   | Inspected          |
| H01 specimen                     | Inspected          |
| Affected owner/resource source   | Focused inspection |
| Native execution                 | NOT RUN            |
| Provider calls                   | None               |
| Repository modifications         | None               |

The session index was accessible, but `work/sessions/2026-12-01.md` returned 404. No missing session content was inferred.

Existing counterpart source inspection was limited to the affected ownership and resource-authority mechanisms. Current counterpart implementation acceptance is not established by this review.

The verdict is delivered for authorized custodian persistence at:

`work/designs/open/playable-campaign-integration/committee/pass-02.md`

It has not been persisted or verified in Git.

## **10. Final committee determination**

# **DEFENDED**

Exact reviewed candidate

`c99b1b9de7904223deac1933db0b3df909f80112`

H01 architectural closure

Accepted

New blocking findings

**0**

M01–M03

Preserved

Independent corrective review

Complete

Owner ratification

Pending

Construction commission

Not granted

Real M1 composition

Held

**Recommendation:** conclude the D07/D09 application-edge architecture iteration. H01 is closed, and Pass 03 is not warranted. Proceed to scoped owner ratification while resolving the remaining real composition contracts through their existing owners.