# **IF-E1-22 | Corrective implementation-readiness Pass 02**

Independent review · 1 December 2026

# **PLANNER-BLOCKED**

The deadline architecture is now substantially correct. Two narrow but consequential custody-contract defects remain.

Critical

# **0**

Residual High

# **2**

Medium outstanding

# **0**

IF-E1-21

READY · Unaffected

IF-E1-22

Correction required

Architecture ratification

Preserved

**Do not delay IF21 construction.** The remaining IF22 corrections are localized planning amendments. Neither requires architectural redesign or reopening the financial-integrity decisions.

## **1. Verified review identity**

| Property           | Verified value                             |
| ------------------ | ------------------------------------------ |
| Repository         | DenisSkulovic/offscreen-rpg                |
| Target             | `implementation/inference-foundation`      |
| HEAD               | `b32110c8e6b824e5299be365d7f1b0ac8f2241bd` |
| Candidate ancestry | Direct descendant of Pass 01 candidate     |
| Ahead / behind     | 1 / 0                                      |
| Changed files      | 9 documentation files                      |
| Source changes     | None                                       |
| Review mode        | Independent, read-only                     |

The requested commit subject matches exactly:

`docs(IF-E1-22): resolve residual deadline readiness findings`

Evidence: [Published corrective candidate](https://github.com/DenisSkulovic/offscreen-rpg/commit/b32110c8e6b824e5299be365d7f1b0ac8f2241bd?utm_source=chatgpt.com) · [Candidate comparison](https://github.com/DenisSkulovic/offscreen-rpg/compare/3906f065e40ce6c0fda4676fe7bc0ddc0667387d...b32110c8e6b824e5299be365d7f1b0ac8f2241bd?utm_source=chatgpt.com) · [Persisted Pass 01 verdict](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/work/changes/open/inference-foundation/readiness/final-source-corrective-readiness-pass-01.md?utm_source=chatgpt.com)

I loaded the applicable agent instructions, review policy, readiness procedure, engineering knowledge route and corrected IF22 packet.

## **2. Finding closure**

**IF-CR-H01 · PostgreSQL acquisition boundary**

Partially resolved

The actual injected Client boundary is now correctly selected. Acknowledged container identity can still remain trapped inside pending acquisition.

**IF-CR-H02 · Absolute grace and cleanup custody**

Partially resolved

Absolute deadline precedence and phase fencing are accepted. The owned-Run disposal callback contains a consequential result-contract contradiction.

**IF-CR-M01 · Platform command defaults**

CLOSED

The 15-second platform default, explicit owner timeout and remaining phase allowance are correctly preserved.

## **3. Accepted corrections**

The planner has resolved most of the original counterexamples. These decisions should not be reopened.

| Boundary                                             | Disposition |
| ---------------------------------------------------- | ----------- |
| Actual injected PostgreSQL Client interception       | Accepted    |
| Guard before connection and each bootstrap statement | Accepted    |
| Attempted connection registered before connect       | Accepted    |
| Pending or failed client disposal blocks deletion    | Accepted    |
| Independent rollback/end cleanup authority           | Accepted    |
| Absolute deadline and grace precedence               | Accepted    |
| Permanently latched invalid clock                    | Accepted    |
| Phase-scoped journal with originating token          | Accepted    |
| No detached destructive cleanup                      | Accepted    |
| Fresh successor cleanup control                      | Accepted    |
| Actual shared-owner proof fixture                    | Accepted    |
| Native command timeout defaults                      | Accepted    |

### **Absolute phase semantics**

The corrected contract now explicitly distinguishes execution expiry from loss of custody authority.

Timers notify. Absolute time decides. A late timer cannot extend either boundary.

The following adversarial cases now have determined outcomes:

| Observation                                      | Outcome                                          |
| ------------------------------------------------ | ------------------------------------------------ |
| Completion exactly at D                          | Timeout                                          |
| Settled completion between D and G               | Timeout; authorized cleanup possible             |
| Completion exactly at G                          | Fence; no automatic cleanup                      |
| Both timers starved                              | Absolute-time rules still apply                  |
| Clock moves backwards                            | Permanent invalid-clock latch                    |
| Obsolete journal callback during successor phase | Refused by originating token                     |
| Late successful release within cleanup grace     | Actual disposition retained; qualification fails |
| Completion after fence                           | No custody mutation or detached cleanup          |

This is a sound resolution of the original timing-state-machine ambiguity.

## **4. Residual IF-CR-H01**

HIGH · T02 / T04

**An already acknowledged Docker container ID can remain unpublished while PostgreSQL acquisition is pending.**

The selected wrapper solves the original unguarded bootstrap SQL problem. However, the acknowledgment publication boundary remains too late.

### **Actual source evidence**

The shared Docker owner performs the following sequence:

1. Executes `docker create` and obtains the actual container ID.
2. Verifies and starts the container.
3. Waits for readiness.
4. Connects through the injected PostgreSQL Client.
5. Performs bootstrap SQL and runtime authentication.
6. Returns its resource or partial owner receipt.

Sources: [Docker acquisition, lines 803–1107](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/tools/verification/resources/postgres/docker.mjs?utm_source=chatgpt.com#L803-L1107), [Corrected execution contract §§2–2.1](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/work/changes/open/inference-foundation/2026-12-01--if-e1-22-qualification-deadline-correction/EXECUTION.md?utm_source=chatgpt.com).

The packet captures the exact ID inside the command adapter, but specifies journal acknowledgment on successful owner return, returned failure or thrown failure.

None of those outcomes necessarily occurs before G.

### **Counterexample**

Illustrative SQL acquisition: D = 60s, G = 70s

0s

**Resource intent recorded**

2s

**Docker create acknowledges exact ID**

ID captured privately by the fixture adapter.

5s

**PostgreSQL connection remains pending**

Shared owner has not returned.

60s

**Execution deadline expires**

70s

**Runner fences and finalizes**

Unresolved intent, but no published container ID.

An actual acknowledgment obtained at 2s becomes inaccessible to the finalized runner.

This violates the requirement to preserve acknowledged ownership when bootstrap becomes unsettled. It does not merely reduce diagnostic detail: the exact identity required for later owner-authorized reconciliation is known but lost from the durable receipt.

### **Required correction**

Amend the existing local command adapter contract, without modifying the shared Docker owner:

- Publish the exact validated container ID at the successful `docker create` acknowledgment boundary, before subsequent owner work.
- Preserve the captured ID locally even if journal publication fails.
- Reconcile the later full or partial owner receipt against that acknowledgment without creating duplicate lifecycle transitions.
- Preserve the ID as unresolved if bootstrap remains pending at G. Do not authorize automatic removal.

**Essential negative proof:** actual shared owner, successful create acknowledgment, permanently pending raw Client connection or query, advance through G, finalized unresolved custody containing the exact acknowledged container ID, zero Docker removal attempts.

The existing test requirement permits an unresolved intent as an alternative. For this particular schedule, that is insufficient.

## **5. Residual IF-CR-H02**

HIGH · T03 / T04

**The explicitly selected native disposal callback can discard the unsuccessful cleanup result.**

The absolute grace and phase-token design is now accepted. The residual problem is narrower: the interface between native cleanup and the shared disposal registry.

The actual native cleanup implementation returns:

```
return {
  ok: unresolved.length === 0,
  unresolved,
};
```

The existing registration correctly translates an unsuccessful result into a disposal failure:

```
registry.register(
  'owned-runs',
  'owned-workflow-runs',
  async () => {
    const c = await api.cleanup();
    if (!c.ok) throw fail('cleanup-ambiguous');
  },
);
```

Source: [native-cases.mjs, cleanup and registry registration](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/tools/verification/suites/packages/inference/native-cases.mjs?utm_source=chatgpt.com#L100-L139).

The corrected execution contract and T03 card explicitly select:

```
(ctl) => api.cleanup(ctl)
```

But the actual disposal registry awaits its callbacks and treats normal fulfillment as success. It does not currently interpret returned domain-result objects.

Source: [fixture-db.mjs, disposal registry](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/tools/verification/suites/packages/inference/fixture-db.mjs?utm_source=chatgpt.com#L213-L243).

Literal proposed callback

cleanup resolves

ok: false

Registry sees fulfillment

SQL removal may proceed

Required callback

cleanup resolves

ok: false

Disposal failure thrown

SQL removal withheld

The surrounding prose correctly requires incomplete native disposal to block SQL removal. However, the prescribed callback contradicts that requirement.

### **Required correction**

Preserve the actual source's positive-result discriminator while forwarding the fresh cleanup control:

```
async (ctl) => {
  const c = await api.cleanup(ctl);
  if (c?.ok !== true) {
    throw fail('cleanup-ambiguous');
  }
}
```

No generalized registry result-decoding abstraction is necessary.

The negative proof must specifically exercise a **fulfilled cleanup promise containing&#x20;**`ok: false`, not just a thrown error or pending promise. Assert that the registry records failed disposal, composed close fails, and SQL removal is withheld.

This is a small textual correction, but a material resource-custody boundary.

## **6. Shared-owner proof feasibility**

Accepted

The planner correctly replaced the insufficient fake-owner approach.

I verified the actual `withPgClient`, `bootstrapVerifyRuntimeRole`, `createPrivatePgHandle` and Docker test fixtures.

In particular, the proposed proof correctly recognizes both unusual failure paths:

| Actual owner behavior                    | Correct selected response                            |
| ---------------------------------------- | ---------------------------------------------------- |
| `connect()` occurs outside `try/finally` | Register attempted raw client before connect         |
| Owner swallows `end()` rejection         | Independently track actual disposal failure          |
| `BEGIN` acknowledged before deadline     | Permit only authorized cleanup rollback after expiry |
| COMMIT outcome unknown                   | Do not fabricate rollback or commit evidence         |
| Raw client remains pending               | Withhold container removal                           |

Sources: [PostgreSQL owner Client seam](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/tools/verification/resources/postgres/docker.mjs?utm_source=chatgpt.com#L225-L333) · [Existing functional fake precedent](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/tools/verification/resources/postgres/docker.test.mjs?utm_source=chatgpt.com#L26-L178)

The corrected test construction is feasible without infrastructure, network access or changes to shared resource owners.

## **7. IF-CR-M01 closure**

The actual platform command owner declares `PLATFORM_COMMAND_TIMEOUT_MS = 15_000`.

The corrected adapter now preserves the appropriate timeout calculation.

### **Native command timeout discriminator**

Remaining phase allowance

## **23s**

0s

30s

70s

Default platform command

15s

Explicit namespace command

23s

General qualification command

23s

Effective timeout is the minimum of the applicable command bound, remaining phase time and 60-second ceiling. Zero remaining means no spawn.

The initial platform preflight also retains the 15-second default.

Source: [Actual platform command owner](https://github.com/DenisSkulovic/offscreen-rpg/blob/b32110c8e6b824e5299be365d7f1b0ac8f2241bd/infra/platform/common/commands.mjs?utm_source=chatgpt.com#L12-L51).

**M01 is closed.** No additional planning work required.

## **8. Task dispositions**

| Change / task                  | Disposition        |
| ------------------------------ | ------------------ |
| IF21 · T01–T03                 | READY, preserved   |
| IF22 · T01 Runner and evidence | READY in isolation |
| IF22 · T02 SQL control         | Residual H01       |
| IF22 · T03 Native control      | Residual H02       |
| IF22 · T04 Joined proof        | Dependency-blocked |

T01's accepted disposition does not authorize dispatch from an otherwise planner-blocked Change.

### **Review worksheet**

| Gate                            | Pass 02                                 |
| ------------------------------- | --------------------------------------- |
| G0 Repository and authority     | PASS                                    |
| G1 Source and interface mapping | PASS                                    |
| G2 Frozen decisions             | FAIL: two narrow custody contradictions |
| G3 Task executability           | FAIL: affected T02/T03 instructions     |
| G4 Parent dispatch              | PASS                                    |
| G5 Dependencies and isolation   | PASS                                    |
| G6 Assigned proof               | FAIL: two essential discriminators      |
| G7 Cost and closure             | PASS                                    |

All unaffected Pass 01 dispositions remain valid.

## **9. Execution route**

Construction lane

**IF21**

Eligible for separate commission

T01 → T02 → T03

Source acceptance and join

Parallel planning lane

**IF22**

Two localized corrections

Correct acknowledgment and disposer contracts

Residual closure review

**IF22 construction**

Only after both lanes clear

T01 → T02 → T03 → T04

**Final independent source acceptance**

Then separately authorized qualification

SQL qualification obligations

# **25 / 25**

Preserved in plan

0 executed

Native qualification obligations

# **5 / 5**

Preserved in plan

0 executed

## **10. SHA-bound receipt**

Independent corrective readiness · Pass 02

&#x20;Copy receipt

# **PLANNER-BLOCKED**

b32110c8e6b824e5299be365d7f1b0ac8f2241bd

0 Critical / 2 residual High / 0 outstanding Medium\
IF-CR-H01: partial closure; publish acknowledged Docker identity before potentially pending owner bootstrap.\
IF-CR-H02: partial closure; preserve explicit unsuccessful owned-Run cleanup result discrimination while forwarding fresh control.\
IF-CR-M01: CLOSED.\
IF21 READY preserved; may be commissioned independently.\
IF22 construction remains gated by residual closure, commission and IF21 source join.\
Architecture and unaffected dispositions preserved. SQL 25/25 and native 5/5 proof obligations preserved.\
Read-only source review. No execution, repository mutation or persistence.

**Evidence limitations:** Remote SHA-bound source inspection only. Local dirty paths and installed dependencies were not observable. The dated session-minutes path again returned 404. No tests, live operations, implementation or repository writes were performed. This verdict has not been persisted. The two residual corrections are independent reviewer findings, not new owner-approved design decisions.

**Suggested session entry:** IF22 corrective readiness Pass 02 at `b32110c8e`: absolute timing, phase fencing, injected PostgreSQL Client and shared-owner proof design accepted. Two localized custody corrections remain. IF21 READY unaffected.

**Recommendation:** Do not repeat the entire readiness review. Correct the two identified contracts and their exact proof cases, then perform a strictly residual closure check. The underlying design is sufficiently settled; the remaining work is about preserving acknowledged facts and correctly interpreting cleanup results.
