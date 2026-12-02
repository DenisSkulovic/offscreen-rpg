# Independent architecture committee | FPC-D06 Durable Story Execution E1 | Pass 02

**Verdict: DEFENDED, at the selected isolated component architecture scope only.** D6-AC-H01, H02 and H03 are closed. No remaining Critical or High finding established. Six Medium and one Low dispositions from pass 01 remain active, nonblocking. Owner ratification, canonical promotion, construction readiness, commission and qualification are separate gates.

## 1. Identity, authority and review basis

| Field | Value |
|---|---|
| Repository | `DenisSkulovic/offscreen-rpg` |
| Branch | `main` |
| Corrected candidate and initial/final observed main | `46ced04f1a68f4238a55e8223a0a68fdb48d0e38` |
| Original candidate | `443beb71fb4599d5dc27e1e5d94a76150f0f714b` |
| Original verdict | `committee/pass-01.md`, REVISE AND RE-DEFEND |
| Date | 2026-11-30, Europe/Vilnius |
| Authority | Independent read-only corrective architecture review |
| Intended persistence | `work/designs/open/durable-story-execution/committee/pass-02.md` |

[Corrected commit](https://github.com/DenisSkulovic/offscreen-rpg/commit/46ced04f1a68f4238a55e8223a0a68fdb48d0e38) resolved independently and matched main on both checks. Comparison with the original candidate reported 27 commits ahead, zero behind, original candidate as merge base, 118 changed paths. The original persisted verdict was read in full across bounded retrievals. The corrective commit diff and affected dossier statements were inspected; the aggregate comparison was filtered for affected source, standards and canonical owners. Local dirty paths, unpushed work, installed runtime and actual resources are unobserved.

Applied current AGENTS.md, CHATGPT.md, review-policy, target-driven-renewal (impact-based review, selected-scope defense and design-for-change), planning-artifact-quality, professional knowledge and session continuity guidance. Consulted durable-operations for the SQL authority vs lease/native ambiguity distinction. Compared source predicates and native evidence rather than treating author defense as authority. Only the three original blockers, directly affected consequences and relevant intervening drift are in scope. Pass 01's affirmative alternatives, boundary, physical architecture, design-for-change and SOLID conclusions are retained, not newly re-audited.

References below are relative to the corrected candidate unless explicitly pinned otherwise. [Dossier](https://github.com/DenisSkulovic/offscreen-rpg/tree/46ced04f1a68f4238a55e8223a0a68fdb48d0e38/work/designs/open/durable-story-execution); [original verdict](https://github.com/DenisSkulovic/offscreen-rpg/blob/46ced04f1a68f4238a55e8223a0a68fdb48d0e38/work/designs/open/durable-story-execution/committee/pass-01.md).

## 2. D6-AC-H01 — CLOSED

**Original counterexample:** native Run `01a224b6-e8dc-7bca-9c46-5e5ade6204f5` would fail the universal local UUIDv4 rule despite having been successfully qualified.

**Independent evidence:** `packages/domain/storyteller-developer/src/client-primitives.ts` L40–41, L66–68 uses a version-independent UUID-shaped Run predicate and checks the acknowledged handle. `infra/platform/temporal/namespaces.mjs` L68/L88 uses the same canonical shape for namespace identity. `evidence/runs/2026-11-29-durable-execution-e1.md` L11–12 records an admitted namespace ID and three actual native v7 Run IDs, including the original counterexample. These are native evidence, not author-created UUID specimens.

COMPONENT §2 now requires exact lowercase ASCII UUIDv4 for locally allocated IDs, including delivery/invocation/reservation; NativeNamespaceId and NativeRunId are distinct exact 36-character non-nil lowercase UUID-shaped external classes without version/variant restriction. The native route uses the namespace class; delivery and result use NativeRunId, while delivery ID remains local. The mission-derived Workflow ID and actual Activity ID remain distinct non-UUID coordinates. Pure tuple and Node boundaries reject noncanonical spelling, never normalize or substitute native values, and compare exact bytes plus digest. The extra non-nil and exact-length restrictions are explicit fixture policy, not a claim that existing regexes enforce every condition (JS `$` can match before a final line break).

SCHEMA §1 maps both classes to physical PostgreSQL `uuid`, preserving the semantic distinction via local version/variant checks and native non-nil checks, exact lexical validation before input and on decode, and authoritative exact route/context correspondence. Namespace/candidate/bound/invocation/delivery native columns all use the external class; composite FK preserves bound identity. SQL UUID coercion is not claimed to be lexical validation. The recorded v7 value is accepted unchanged by the corrected domain and can round-trip in canonical UUID text. A different well-formed v7 Run does not match the immutable binding. The fixture's local UUIDv4 class remains narrower than the external class.

**Discriminator audit:** A1 assigns independent recorded-v7 positive, exact tuple/receipt/digest, malformed/uppercase/nil and local-v7 negatives, plus syntactically valid wrong native identity. A6 assigns actual namespace/Run propagation and authoritative exact mismatch refusal. A2 retains generated SQL/round-trip proof. This closes the architectural inconsistency; implementation and native/DDL execution remain unproven.

## 3. D6-AC-H02 — CLOSED

**Original counterexample:** an initialized count-zero row could acquire a matching native Run solely from positive observation and allow the first Activity, without the durable start protocol ever being exercised.

**Independent contract check:** SCHEMA §1 now requires bound rows to have count 1–3, nonnull reservation ID/time, sticky positive fact, exact candidate equality and binding before deadline; native gate repeats reservation and exact binding checks under current authority. `positive_seen AND start_count=0` requires parked/unbound with explicit `unreserved-native` reason. RECOVERY §2 and SCHEMA §3.3–4 require the pre-RPC committed descriptor/version/count/reservation snapshot; zero snapshot or current zero count with positive evidence while still unbound atomically records permanent park, owner held disposition, no due work and no effects. A positive with missing/unreadable history or duplicate evidence at zero still parks. The prior reservation is a committed prerequisite, not an in-memory flag or merely a matching native route. COMPONENT §3–4 and CUSTODY §4 carry this invariant.

| Counterexample / ordering | Corrected selected disposition |
|---|---|
| Count zero, exact native candidate appears | Park `unreserved-native`, null bound Run, no gate/effect/publication; no further start. |
| Zero-snapshot positive arrives after another reservation, row still unbound | Park; cannot upgrade stale zero-snapshot evidence into authorization. An already-issued physical send may arrive late but cannot pass gate. |
| Stale negative arrives after positive or competing reservation | Current locked version/count/positive/park predicates refuse stale reservation; bounded counter serialized. |
| Reservation COMMIT unknown | Never reconstruct local send permission from row. Fresh reader may reconcile committed reservation with fresh positive native evidence; subsequent send requires a separately confirmed eligible reservation. |
| Native Start ACK or binding COMMIT response lost | Exact committed binding and prior reservation are re-read; no replacement Run, no second authorized execution. |
| Competing exact/different candidate or later terminal observation | Same binding replay is read-only; different candidate before bind parks; bound identity cannot be replaced. Material contradictory evidence holds new effects, published fact preserved. |
| Lease expires/reclaimed before ACK | ACK requires matching committed bound/parked handoff, exact current lease and affected-row receipt; stale ACK zero. No ACK when durable disposition unknown. |

The native observation linearization boundary is important: a pre-RPC zero snapshot is not a trusted timestamp for native creation. The specified conservative park applies if still unbound; an already committed binding established independently from a reserved snapshot is not overwritten by an older observation. Contradictory evidence fences new effects. This is a deliberate safety/liveness tradeoff within an admitted trusted namespace, **not** per-RPC causal attestation against arbitrary direct native starts. Do not claim that zero-snapshot evidence can retract a completed binding or that an expired lease cancels remote work. Durable reservation before binding and the first gate, rather than external exactly-once start, is the selected invariant. This matches the bounded architecture; stronger external provenance under a hostile namespace is outside this fixture and not silently claimed.

Actual `packages/outbox/src/relay.ts` L7, L31–54 confirms short leases, random lease identities and existing ACK implementation; the newly specified managed expiry/affected-row path is not yet implemented and preserves legacy behavior. Existing outbox and Temporal runtime evidence is precedent, not proof of this new algorithm. No SQL lock crosses RPC, the binding lock arbitrates effects and permanent park, and lease is delivery coordination only. The permanently retained row prevents reauthorization after history retention. No new scheduler or broader production authority required.

**Discriminator audit:** A3 now demands real SQL rejection of bound-with-zero/missing ID/time, zero-snapshot/current-zero park, owner state, null Run, zero effects, no rearm after stale negative, due/row/version counts, committed park/current-lease ACK and stale ACK zero. It explicitly races fresh reservation/late send while unbound and covers ambiguous reservation and binding commits with fresh state. A6 separately requires a real matching unreserved native start and a genuine reserved accepted start with lost ACK. A2 retains competing claimant/expired lease proof. The actual native path, not merely a modeled counter, must prove these. Architecture closed; runtime/SQL proofs NOT RUN.

## 4. D6-AC-H03 — CLOSED

**Original counterexample:** Run A publishes R, then unbound Run B presents the exact R. If history is looked up first, B receives A's completion receipt without authentic origin, even without duplicate scene mutation.

**Independent evidence:** pinned [`temporalio/sdk-typescript` v1.24.0 `packages/activity/src/index.ts` L170–233](https://github.com/temporalio/sdk-typescript/blob/v1.24.0/packages/activity/src/index.ts#L170-L233), blob `9cc53d62b02e288161f7b1c2a6127dab66d4aa1e`, was re-read. `Info` supplies actual `activityId`, `activityType`, `isLocal`, optional `workflowExecution` (Workflow ID/Run ID), optional `workflowNamespace` and `workflowType`. Namespace UUID is not provided by those fields; trusted admission supplies it. Existing `packages/foundation/temporal-runtime/src/client.ts` L93–97 compares namespace name and ID, supporting the independent admitted-host mapping. The required runtime fields exist at the pin; no invented caller-supplied mode/namespace UUID or private SDK API is necessary.

COMPONENT §3 and SCHEMA §3.6 now share one authoritative transaction sequence:

1. Establish authentic entrypoint provenance: actual registered remote workflow Activity context (including fixed type `publish` and Activity ID `fixture.publish.v1`), or separate trusted admitted Node recovery/receipt-only closure. Missing/non-workflow/local/crossed context refuses. No serialized mode, bearer reservation or caller ID constitutes provenance.
2. Lock owner/campaign/operation/execution/delivery in defined order. Match immutable scope, original capture/descriptor, prior start reservation, permanent Run and complete exact saved result/body/seal/delivery correspondence. Native actual context matches rows even for published state.
3. Under same owner locks, current safe disclosure requires enabled owner, current ownership, captured grant epoch and exact scope. This is not a current active frontier or phase predicate. Revocation/epoch change refuses even safe receipt disclosure without changing published truth.
4. Read exact owner-published receipt. Matching history returns original safe tuple/version without new mutation or fresh permit. Crossed/missing claimed receipt is conflict. If absent, receipt-only returns absent and cannot mutate.
5. For unpublished results, enforce fresh current frontier/view/active-stage/grant/pending-effect guards plus mode-specific mutation eligibility: normal native phase/deadlines/terminal fence or confirmed fresh exact-result-bound current one-use recovery reservation. Unknown/consumed/superseded permits cannot mutate. A trusted recovery entrypoint may disclose authorized history without possessing a fresh mutation permit; an old token is not entrypoint authentication.

The original Run B counterexample now fails at authentic exact-context correspondence before any completion receipt can be returned. Correct Run A after a later scene succeeds with same receipt/version if disclosure remains authorized; the frontier is deliberately irrelevant to that read-only branch. A revoked or foreign caller receives typed refusal, not authoritative-looking success, and the owner-published scene/result is absorbing. Unknown publication COMMIT re-reads the exact owner receipt under the same provenance/disclosure ordering; no regeneration. Receipt-only origin cannot mutate even if presented with a recovery permit. Trusted process closure is a host boundary, not a sandbox for hostile in-process code. No new public endpoint or real D04 authorization rule inferred.

**Discriminator audit:** A5 assigns exact well-formed already-published R, wrong origin/namespace/Run/type/Activity/context, foreign/revoked/changed epoch, receipt-only absent, superseded/unknown recovery permit and unchanged receipt/version/scene counts. A6 requires actual Run A retry after later scene (lost post-COMMIT Activity response while within existing bounded retry window), actual wrong/unbound Run B invoking exact R, and reaching provenance branch rather than an early malformed decoder. No reset/restart or artificially expanded selected deadline is authorized to manufacture the positive. Native/adapter tier differences are explicit. This is feasible architecture proof allocation, not executed proof. The original ambiguity is resolved.

## 5. Corrective specimen, impact and retained boundary

`specimens/committee-corrections.py` was inspected. Nine tests model the local/native distinction, zero count and zero-snapshot park, unknown reservation commit, ACK disposition, historical native context, disclosure and recovery provenance versus permit. It deliberately substitutes Boolean context/authority, simplified counters and sequential state changes for native context, real SQL, process-local permit custody and concurrent RPCs. It does not enforce the complete SQL state, all identity/route coordinates, actual one-use permit lifecycle, true lease expiry, full byte chain or real native history. The author's reported 9/9 is not an independent run. No specimen defect is used to waive required proof; the normative protocols and A1/A3/A5/A6, not these modeled Booleans, close the architecture findings.

Aggregate comparison showed no changed root instructions, `.agents` rules, outbox, DB, Temporal runtime, storyteller-developer, agent-worker, Temporal infrastructure, lockfile or canonical technical paths in the filtered impacted set. D06 changes are the eight corrected normative/supporting files, SEAMS status refresh, original committee receipt and corrective specimen. Intervening D05 accepted isolated component was independently checked at `work/designs/archive/storyteller-mission/ACCEPTANCE.md`: accepted source `7763ad3e6185810e7ad457daa917828b6b09405e`, ST-A1–A9 satisfied, ST-J1–J4 held. This is compatible with J2, not evidence that real native Storyteller composition is ready. Adjacent D08 corrections, player-experience changes and register/session drift do not activate D06 or change its selected fixture authority. No material new regression identified in affected scope; not a new whole-programme audit or certification of parallel branches.

Retain the provider-free isolated component: new private story-execution package, existing managed DB/outbox, fixed deterministic fixture, actual SQL authority and local native Temporal qualification; one operation/mission, at most one authorized bound Run, logical effect and exact terminal/publication custody. No real D04/D02/D05/Core adapter, public API, paid effect, ordinary deployment/profile activation or substitute public operation ledger. The original decision to use an isolated qualification host and real disposable PG remains supported. All A1–A8 gates NOT RUN; generated migration and actual native transport/context, race injection, resource role/lease, closure and cleanup remain mandatory. No source tests, abstract specimen execution, live operation or native proof run by this reviewer.

## 6. Preserved nonblocking dispositions and successor obligations

| Finding | Disposition and durable destination (unchanged) |
|---|---|
| D6-AC-M01 | Fixture ABI differs from real D05; explicit versioned adaptation. COMPONENT/SEAMS, component README, J1/J2. |
| D6-AC-M02 | Raw canonical native payload, effective bounds, exact-run/chain and artifact evidence. RECOVERY/PROOF, runtime qualification owner, A6. |
| D6-AC-M03 | Internal reason/status mapping must preserve D04 truth/version, no fabricated terminal success. Component authority mapping and D04/D09, J1. |
| D6-AC-M04 | Abstract/local proof does not establish actual concurrency, hard loss or multi-instance deployment. PROOF A3/A6/A7; Worker/DER for excluded hard-loss/scale. |
| D6-AC-M05 | Actual generated PG/Drizzle DDL, null/byte/collation/grant/migration compatibility. SCHEMA/PROOF, DBF/migration owner, A2. |
| D6-AC-M06 | Same `continue.v1` key across distinct captured bases must be discriminated. A4/A8, D04 choice/offer J1. |
| D6-AC-L01 | Historical wording remains superseded by selected COMPONENT/SCHEMA/PROOF/DEFENSE; documentation owner consolidates at normal closure. |

Carry these into enduring code-adjacent/canonical ownership at normal promotion and closure, not just this receipt. They do not mandate another corrective pass.

- J1: actual D04/D02 authority, capture, scope FK, private phase, current grants, lock hierarchy, real adoption, receipt projection and recovery/disclosure contract.
- J2: actual D05 preparation/release, typed Core recipe, native Activity/tool observation, body/seal/result and applicable artifact/deployment/native proof. D05 isolated acceptance is a prerequisite only.
- J3: real D07/D08/D09 authenticated player path, opening plus at least two continuations, polling/reload/history, exact publication/recovery; ordinary role/profile and deployment gates.
- J4: actual D03 exclusive funded authority, exact settlement and eligibility/lock-order, unresolved-send custody and explicit spend permission.

## 7. Verdict and handoff

**DEFENDED** at `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`: 0 Critical, 0 High, 6 retained Medium, 1 retained Low. H01/H02/H03 closed; no new material finding established. Recommend owner ratification of the exact selected isolated E1 architecture without another committee round for deferred polish. The original pass-01 affirmative conclusions and successor obligations stand. This is not ratification, canonical promotion, readiness, implementation, migration, native qualification or commission. A1–A8 NOT RUN; no real integration acceptance, provider use or live operation.

Read-only artifact for custodian persistence. The pass-02 path returned NOT_FOUND at the reviewed SHA; it was not remotely created. Verify current local repository/branch/ancestry and any affected dossier/instruction drift before applying the add-only receipt. Keep independent pass 01 unchanged. Local uncommitted changes and future remote updates are unobserved. Re-review only material affected drift. The separate session-minutes append remains for the authorized custodian; no shared minutes edits bundled with this receipt.

Proposed continuity entry: FPC-D06 focused independent architecture pass 02 at `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`: DEFENDED (0 Critical/0 High/6 retained Medium/1 retained Low); H01–H03 closed at architecture scope. A1–A8 NOT RUN and J1–J4 retained; owner ratification separate. No native, implementation, canonical promotion or commission.
