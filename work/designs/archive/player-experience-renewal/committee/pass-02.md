# **PX-D01 E1 | Corrective Architecture Committee**

**Pass 02 · 30 November 2026**

## **1. Verified review identity**

| Item                        | Verified value                             |
| --------------------------- | ------------------------------------------ |
| Repository                  | `DenisSkulovic/offscreen-rpg`              |
| Integration branch          | `main`                                     |
| Corrected candidate         | `202af89fe0efb0678ec48c106405ab8e10bf4ae1` |
| Observed remote HEAD        | Identical to corrected candidate           |
| Original reviewed candidate | `67bd0236c134a76669433e56ec33cf6f9c845b43` |
| Ancestry                    | Verified: 5 commits ahead, 0 behind        |
| Authority                   | Independent, read-only corrective review   |

[Corrective comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/67bd0236c134a76669433e56ec33cf6f9c845b43...202af89fe0efb0678ec48c106405ab8e10bf4ae1?utm_source=chatgpt.com) · [Frozen candidate](https://github.com/DenisSkulovic/offscreen-rpg/commit/202af89fe0efb0678ec48c106405ab8e10bf4ae1?utm_source=chatgpt.com)

The current repository and ChatGPT entry instructions have been retrieved. Local uncommitted changes are unobservable and outside this verdict.

The comparison contains parallel planning and canonical-promotion work for other Designs. Those changes are considered only where they intersect PX-D01's contractual boundaries.

## **2. PX-D01-AC-H01 | Launch input versus legacy publication**

CLOSED IN DESIGN

Previously High

The correction resolves the original contradiction without subordinating the intended product to obsolete backend mechanics.

Public input contract versus legacy output capability

Target input

## **24,000**

Legacy scripted paragraph

## **6,000**

Schema character limits, not measured generation capability.

### **2.1 Independent source verification**

| Actual source                                                                                                                                                                                               | Verified behavior                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| [story-launch.ts:5–20](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/packages/story-interface/src/story-launch.ts?utm_source=chatgpt.com#L5-L20)             | Prompt and customized preset permit 24,000 characters.       |
| [launch-put.ts:121–158](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/game-authority/src/launch-put.ts?utm_source=chatgpt.com#L121-L158)                | Both supplied prompt variants become one scripted paragraph. |
| [stories.ts:44–48](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/packages/story-interface/src/stories.ts?utm_source=chatgpt.com#L44-L48)                     | Published paragraph limit is 6,000.                          |
| [writer-mission.ts:361–368](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/packages/storyteller/src/tasks/writer-mission.ts?utm_source=chatgpt.com#L361-L368) | Opening proposal consumes the actual passage schema.         |
| [launch-put.ts:310–410](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/game-authority/src/launch-put.ts?utm_source=chatgpt.com#L310-L410)                | Identifies the precise pre-admission insertion point.        |

The selected guard in PHYSICAL §3.2 uses the actual output schema and the existing paragraph builder, rather than duplicating a hardcoded 6,000-character business rule.

This is the appropriate minimal correction.

### **2.2 Durable side-effect exclusion**

The proposed guard executes after request parsing, URL/body identity validation and the existing read-only owner-scope check, but before `admitLaunchOperation`.

Consequently, a rejected invocation cannot reach new durable operation admission, resource reservation, Library staging, writer-mission admission or publication.

This does **not** assert that another invocation of the same operation identity never performed those effects. Previously admitted records remain untouched and discoverable through the existing GET.

That distinction is important and correctly preserved.

### **2.3 Error propagation**

I verified the existing propagation chain:

**Game authority**

StoryError('invalid', 'legacy_opening_prompt_unsupported')

**Internal HTTP and remote seam**

400 · structured code and reason preserved

**Public guarded API**

400 · invalid · legacy_opening_prompt_unsupported

**Creation controller**

Explicit rejection, retained prompt, unresolved operation pointer

The relevant source is [game-authority/server.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/game-authority/src/server.ts?utm_source=chatgpt.com#L978-L1012), [game-authority-client.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/api/src/modules/stories/game-authority-client.ts?utm_source=chatgpt.com#L230-L244) and [story-http-context.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/api/src/modules/stories/story-http-context.ts?utm_source=chatgpt.com#L43-L63).

No new error protocol or status union is necessary.

### **2.4 Boundary proof assessment**

The following expected outcomes are adequately specified for construction:

| Input length | Target parser | Legacy output path    |
| ------------ | ------------- | --------------------- |
| 6,000        | Accept        | Eligible to proceed   |
| 6,001        | Accept        | Pre-admission refusal |
| 15,000       | Accept        | Pre-admission refusal |
| 24,000       | Accept        | Pre-admission refusal |
| 24,001       | Reject        | Not reached           |

One source-specific detail for the eventual tests: the existing [public launch controller](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/api/src/modules/stories/controllers/catalogue-and-launch.ts?utm_source=chatgpt.com#L44-L69) maps malformed request parsing to `conflict`. Therefore, do not assume the public 24,001-character rejection must return HTTP 400. The new legacy capability refusal specifically returns 400.

### **2.5 Conservative recovery judgment**

The potentially unnecessary recovery hold of up to 24 hours is an explicitly acknowledged availability trade-off, not an unresolved architectural contradiction.

A known rejected invocation is not a globally authoritative settlement receipt. Preserving the exact pointer, avoiding automatic resubmission and allowing explicit observation is safe within the selected temporary compatibility boundary.

**Disposition:** AC-H01 is closed at architecture level. Full-range successful generation remains renewed-backend work. I do not require prompt splitting, frontend restriction, legacy generator rehabilitation or a new operation-release protocol.

## **3. PX-D01-AC-H02 | Resource refusal versus cached authority**

CLOSED IN DESIGN

Previously High

The corrected architecture properly distinguishes an authenticated owner from the continuing availability and authorization of an individual resource.

It resolves the original defect through a small extension of existing QueryClient epoch custody, rather than introducing another authorization system.

### **3.1 Exact refusal scope**

Refusal propagates downward through dependent resources, not sideways to independently authorized projections.

| Authoritative refusal | Now      | Journal prose | Historical fork |
| --------------------- | -------- | ------------- | --------------- |
| Owner denial          | Blocked  | Blocked       | Blocked         |
| Story snapshot 404    | Blocked  | Blocked       | Blocked         |
| Chronology 404        | Retained | Blocked       | Blocked         |
| Checkpoint 404        | Retained | Retained      | Blocked         |

The correction also preserves independently authorized collection rows. It does not fabricate story deletion or retire the entire owner following an ordinary resource refusal.

This is the correct scope.

### **3.2 Transport classification**

I inspected the actual [web-transport.ts:394–485](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/shared/api/web-transport.ts?utm_source=chatgpt.com#L394-L485).

The transport already distinguishes:

- Ordinary guarded domain responses.
- Owner change and authoritative denial.
- Protocol refusals, including certain 404 responses.
- Unavailability, suspension and cancellation.

The selected latch is established only by the appropriate returned guarded resource response. It does not infer resource authority from arbitrary exception text or an untrusted error body.

The existing outer owner fence remains dominant.

### **3.3 Request-generation fencing**

The proposed monotonic watermark is sufficient to distinguish obsolete requests from subsequent authorized recovery.

Illustrative request ordering

Importantly, the watermark is the issue high-water mark at refusal observation, not merely the epoch of the request returning 404.

Therefore, even a request issued after the refusing request but before its refusal was observed cannot accidentally restore authority.

The design also correctly retains the watermark after recovery. An older continuation does not become eligible merely because the latch has subsequently reopened.

### **3.4 Actual Query commit behavior**

This is the most technically consequential part of the correction.

The existing [story-snapshot-query.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/shared/api/story-snapshot-query.ts?utm_source=chatgpt.com) performs the following sequence:

1. Allocate an epoch.
2. Execute the guarded GET.
3. Reconcile through `writeStorySnapshot`.
4. Return the resulting cached snapshot to Query.

That fourth step matters. Query itself subsequently processes the successful query-function result. Merely protecting an explicit `setQueryData` call is not a complete solution.

The corrected PHYSICAL contract recognizes this distinction. It requires both an eligible read and an actually committed corresponding observer result before releasing the refusal latch.

| Recovery approach                                         | Disposition                     |
| --------------------------------------------------------- | ------------------------------- |
| Check `isError`                                           | Insufficient                    |
| Clear the error state                                     | Insufficient                    |
| Invalidate the query                                      | Insufficient                    |
| Return an old cached fallback                             | Forbidden                       |
| Accept a later mutation result                            | Forbidden as recovery authority |
| Fresh guarded GET, fenced write and verified Query commit | Selected                        |

I additionally inspected the accessible upstream TanStack Query implementations of [Query](https://github.com/TanStack/query/blob/main/packages/query-core/src/query.ts?utm_source=chatgpt.com), [QueryObserver](https://github.com/TanStack/query/blob/main/packages/query-core/src/queryObserver.ts?utm_source=chatgpt.com), [QueryClient](https://github.com/TanStack/query/blob/main/packages/query-core/src/queryClient.ts?utm_source=chatgpt.com) and [infinite-query behavior](https://github.com/TanStack/query/blob/main/packages/query-core/src/infiniteQueryBehavior.ts?utm_source=chatgpt.com).

They support the proposed mechanism:

- Query commits successful query-function results itself.
- Observer refetch updates and returns the resulting observer state.
- Cancellation can revert Query state.
- An ordinary infinite-query refetch reconstructs loaded pages from fresh reads rather than merely fetching the next page.

**Evidence limitation:** the repository pins TanStack React Query `5.107.1`, but I could not retrieve that exact upstream version's source. The upstream inspection corroborates the mechanism, not the exact installed dependency's behavior. The assigned actual-Query tests against the locked toolchain remain indispensable.

That limitation does not require another architectural decision because the corrected contract already specifies the required commit behavior and assigns its executable proof.

### **3.5 W03 snapshot reconciliation**

The existing [story-snapshot-write.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/shared/api/story-snapshot-write.ts?utm_source=chatgpt.com) and [story-snapshot-reconcile.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/shared/api/story-snapshot-reconcile.ts?utm_source=chatgpt.com) establish owner and snapshot ordering.

However, snapshot version ordering is not authorization ordering.

The correction establishes the appropriate precedence:

**1**

**Owner fence**

Is the initiating owner still active?

**2**

**Resource refusal and request generation**

Is this resource and completion currently eligible?

**3**

**W03 reconciliation**

Does the snapshot satisfy domain ordering?

**4**

**Actual committed Query result**

Can authorized content now be presented?

A higher `viewVersion` cannot override an unresolved refusal. Conversely, a fresh authorized GET cannot bypass W03 merely because it is being used for recovery.

Both invariants survive.

### **3.6 Mutation admission and operation custody**

I traced the actual affected command paths.

| Source owner                                                                                                                                                                                                | Required fenced behavior                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [use-resolution-command.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/features/play/use-resolution-command.ts?utm_source=chatgpt.com)       | Submit, digest completion, retry, conflict GET and settlement |
| [use-control-command.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/features/play/use-control-command.ts?utm_source=chatgpt.com)             | Submit, retry, conflict GET and snapshot acceptance           |
| [use-campaign-command.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/features/play/api/use-campaign-command.ts?utm_source=chatgpt.com)       | Activity, offer and settings commands                         |
| [use-preset-save.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/features/play/use-preset-save.ts?utm_source=chatgpt.com)                     | Admission from the refused story surface                      |
| [use-fork-historical-scene.ts](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/apps/web/src/features/play/use-fork-historical-scene.ts?utm_source=chatgpt.com) | Exact checkpoint admission and completion handoff             |

The design explicitly covers actual transport admission rather than relying on disabled buttons or render-time booleans.

It also correctly preserves already-admitted operation custody.

**Refusal is not cancellation.**

An existing operation may settle independently. The client must not disclose a refused snapshot, issue a follow-up mutation, clear an ambiguous operation envelope or navigate from an obsolete completion merely because an earlier request eventually succeeded.

The distinction between settlement evidence and presentation eligibility is sufficiently resolved.

### **3.7 Recovery and negative proof**

The corrected design contains the indispensable counterexamples within the existing P3/P4 proof structure.

**Required proof discriminators**

NOT RUN

Cached story → same-owner 404

Hide entire story surface

Cached checkpoint → checkpoint 404

Keep authorized chronology; block fork

Earlier GET → late success

No restoration or stale write

Higher-version PUT → late success

No refused snapshot merge

Refusal during command digest

No subsequent dispatch

Transient error without refusal

Preserve applicable existing stale-read policy

Fresh authorized committed GET

Restore exact resource only

Ancestor recovers

Descendants require post-barrier reads

Owner or story ABA

Reject obsolete continuations

During construction planning, the actual-Query test should explicitly exercise cancellation reverting cached state, delayed hydration, infinite-query page completion and final observer commit ordering. These are concrete discriminators of the already selected invariants, not additional architectural scope.

**Disposition:** AC-H02 is closed at architecture level. The proposed mechanism is sufficiently determined, appropriately bounded and feasible to prove.

## **4. Preservation of the nine nonblocking findings**

I reconciled the original independent findings against the corrected DEFENSE, PHYSICAL, TARGET, README and Undertaking records.

All nine remain accounted for.

| Finding                                   | Severity | Corrective disposition                                                     |
| ----------------------------------------- | -------- | -------------------------------------------------------------------------- |
| M01 · Failed launch acknowledgement       | Medium   | Preserved; conservative settlement and retention limitations explicit      |
| M02 · Checkpoint hash assurance           | Medium   | Clarified; schema validity is not independent historical hash verification |
| M03 · Initial SSR versus mounted recovery | Medium   | Preserved as separate P1/P3 discriminator                                  |
| M04 · Neutral Journal paint               | Medium   | Retained under P2/P5 actual composition proof                              |
| M05 · Mandatory-character copy            | Medium   | Explicitly assigned to affected player copy and P1                         |
| M06 · Route-level error lifetime          | Medium   | Actual A-error → B navigation proof retained                               |
| M07 · Normative reading-route economy     | Medium   | Improved README; remaining consolidation deferred                          |
| L01 · Undertaking progress wording        | Low      | Milestone reconciled                                                       |
| L02 · Historical consultation provenance  | Low      | Missing original receipt honestly recorded                                 |

Original findings accounted for

**9/9**

Their durable-owner transfer remains a promotion and closure responsibility. None requires another independent corrective pass.

## **5. Parallel Design seam verification**

The intervening canonical promotion and construction planning of FPC-D06 and FPC-D08 do not invalidate PX-D01.

Dashed connections represent later integration and coordination, not current construction dependencies.

| Neighbor | Verified disposition                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------- |
| FPC-D04  | Domain action and resource authority remain server-owned.                                                              |
| FPC-D05  | No private Storyteller internals enter player presentation.                                                            |
| FPC-D06  | Newly promoted private execution custody does not become a player status protocol.                                     |
| FPC-D07  | Owns eventual renewed backend adoption and retirement of the scripted output guard.                                    |
| FPC-D08  | Newly ratified isolated application edge preserves legacy guarded routes; no competing player cache or identity owner. |
| FPC-D09  | Proposed operation admission and receipt semantics remain compatible with conservative recovery.                       |

Relevant refreshed evidence includes the [D06 canonical execution contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/packages/domain/story-execution/CONTRACT.md?utm_source=chatgpt.com), [D08 web construction contract](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/work/designs/archive/authenticated-api-web-integration/implementation-record/WEB-CONSTRUCTION.md?utm_source=chatgpt.com) and [D09 convergence record](https://github.com/DenisSkulovic/offscreen-rpg/blob/202af89fe0efb0678ec48c106405ab8e10bf4ae1/work/designs/open/api-operation-admission-delivery/CONVERGENCE.md?utm_source=chatgpt.com).

No new cross-Design blocking dependency is justified.

PX-D02–06 retain their original successor responsibilities. Next.js native C2 remains open under its existing qualification owner.

## **6. Directly introduced material regressions**

**None identified at architectural resolution.**

The focused corrective commit changes the dossier, session records and Undertaking descriptions. It does not implement application-source changes or silently promote the proposed PX-D01 contracts.

The selected corrections preserve the previous architecture's principal properties: stable story-level command custody, feature-local visual composition, existing guarded transport, exact publication identity, scoped presentation and finite product scope.

The added resource-authority metadata is justified by a demonstrated correctness gap. It is not a speculative state-management framework.

## **7. Final independent committee verdict**

PX-D01 · Evolution 1 · Corrective pass 02

# **DEFENDED**

Both original blocking findings are closed at architecture level. The selected E1 architecture remains unchanged in scope and purpose.

Critical

# **0**

High

# **0**

Medium

# **7**

Low

# **2**

**AC-H01** · Closed

Legacy failure boundary

**AC-H02** · Closed

Resource read authority

No new blocking findings

### **Lifecycle disposition**

Original architecture committee

REVISE

Corrective author delivery

COMPLETE

Independent corrective committee

DEFENDED

Owner ratification

NEXT

Canonical promotion and construction planning

PENDING

Implementation readiness and commission

PENDING

Source and assigned qualification proof

NOT RUN

### **SHA-bound review receipt**

| Field                    | Value                                                  |
| ------------------------ | ------------------------------------------------------ |
| Design                   | PX-D01 Player Experience Renewal                       |
| Evolution                | E1                                                     |
| Review                   | Independent corrective architecture committee, Pass 02 |
| Candidate                | `202af89fe0efb0678ec48c106405ab8e10bf4ae1`             |
| Verdict                  | **DEFENDED**                                           |
| Original blockers closed | 2/2                                                    |
| New blockers             | 0                                                      |
| Owner ratification       | Pending                                                |
| P1–P6                    | NOT RUN                                                |
| Native C2                | Existing outstanding obligation                        |
| Repository mutation      | None                                                   |

Proposed receipt destination for the authorized custodian:

`work/designs/open/player-experience-renewal/committee/pass-02.md`

### **Review limitations and authority**

This is a focused, read-only source and architecture assessment. I reused the original unaffected committee evidence rather than reopening the complete investigation.

Exact pinned TanStack dependency internals could not be independently retrieved; corresponding locked-toolchain proof remains required during implementation. No repository tests, native browser qualification, durable database experiments or provider operations were executed.

No new product decision, canonical promotion, ratification or implementation commission has been made on the owner's behalf.

## **Final judgment**

The corrected design achieves the appropriate balance.

The frontend retains its intended 24,000-character contract. The obsolete backend receives only the minimal defensive guard necessary to avoid known-invalid durable work. Cached content and previously captured commands cannot override subsequent authoritative resource refusal.

**The candidate is suitable for owner ratification. No further architecture correction cycle is required.**