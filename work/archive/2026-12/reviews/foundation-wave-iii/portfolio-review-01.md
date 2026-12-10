# Wave III | Independent portfolio committee, review 01

**Overall:** the five Wave III Designs form a conventional, coherent foundation with clean single-owner seams. **Six of eight Changes are READY or READY (dependency-gated)** for separate owner commission. **One new High (LLM-PF-H01) blocks only LLM streaming:** the streaming resource admission is a bespoke memory-charge formula. The installed SDK already provides the native mechanism that this formula approximates. LLM complete generation is DEFENDED and can be ratified as a narrowed E1 now. DEV-D01-06 stays evidence-gated on C-G01. Zero Critical findings in any selected offline scope. AI/USG C01 (Critical) stays an enforced exclusion, not a finding against these evolutions.

## 1. Identity, revisions and evidence limits

| Item | Value |
| --- | --- |
| Repository / branch | `DenisSkulovic/offscreen-rpg`, `main`. Local `main` = `origin/main` = `b0b8c098713125778bc1779a51ef9df433914aed` (fetched 2026-12-04). Primary checkout clean. |
| Candidate | The commit that publishes the [portfolio handoff](portfolio-handoff.md), blob `16f418f4ad57`. No packet or design source changed after it. |
| Worktrees | 122 linked worktrees. None on a Wave III Change or Design branch. `git branch -a` shows no `change/{llm,usg,ent,dev,ui}-d01-*` and no `implementation/{llm-execution,usage,entitlements,development-platform-services,ui-foundation}`. The only filter hit was the unrelated `change/do02-admin-identity-usage`. |
| Design candidates | LLM E1 `e2c486663b9851994646084d1a98e1754b3747f6` (E1 blob `80b4267fe780`, identical at HEAD), unratified. USG E1 `1b552d79`, AUTHZ E1 `d20fd36e`, ENT E1 `26e18f57`, DEV E2 `0a725f19`, UI E1 `299c5d8e`: all ratified. |
| Packet blobs at HEAD | LLM-D01-01 CHANGE/TASKS/SOURCE-MAP/PROOF `252457aed2e0`/`fc32016af604`/`791711b76402`/`be5f4a2a6cc8`. ENT-D01-01 `906dd7acdd4a`/`69b6385998a0`/`1283f6321045`/`f0c3d2b35277`. USG-D01-01 `0e8852819a93`/`e75fd949ab69`/`b1b35cc9e10b`/`3c2895042486`. DEV-D01-04/05/06/07 CHANGE `34451503a858`/`85e33d713f22`/`b99ea2640357`/`91705a85e8f5`, TASKS `fad6984d4e2f`/`d4c194e3500d`/`3aea9b9ce2a1`/`dc9cc7c8a386`. |
| Role / date | Independent portfolio committee (Claude Code, Opus 5.5). The reviewer did not author any candidate, packet or prior pass. Read-only toward candidates. 2026-12-04, Europe/Vilnius. |

**Evidence this committee produced (local, read-only):**

- **Anchor blobs at HEAD.**
  - ENT: 8 of 8 match.
  - USG: all 27 SOURCE-MAP anchors match.
  - Models: manifest `a81c32b6` and adapter test `f9838fe8` match.
  - DEV-05: 11 anchors match. One prefix typo is recorded as DEV-R01-L01.
- **Source drift.** No commit since the planning observations (`b0ecc23c9`, `817b2a93b`) touches `apps/web`, `apps/api`, `scripts`, `infra/development`, root `package.json`, `compose.yaml`, `packages/ai/models`, `packages/foundation/db`, `tools/db-migrations` or `pnpm-lock.yaml`. Only Commerce docs changed (`4808315a5`, `5f20e2b80`).
- **USG G01 census reproduced** with the PROOF's exact `git grep`. Only `cli.ts`, the two `REAL_HISTORY` DB tests, the registry fixture and the legacy dev-slot/tenant migrators match. There is no runtime `@offscreen/usage` caller. This matches SOURCE-MAP and P-M01.
- **Canonical drift since AUTHZ promotion `4808315a5`.** `spending-and-entitlements.md` changed only through the USG ratification, which preserves the selected authority and dispatch section. Lock `714092631` is consistent across the spending page, the ENT CONTRACT and the USG INTERFACES. **No AUTHZ contradiction.**
- **Installed AI SDK (`ai@7.0.183`, Node 24.19.0).**
  - `onStepEnd`, `parseCompleteOutput`, `streamRetries` and the "Omit to disable all stream retry" text are present in `dist/index-D1zb0Eh5.d.ts`.
  - `wrapStream` is present in provider 4.0.39.
  - **Also present:** public `experimental_streamTextLowMemory` (d.ts ~4348). It returns `StreamTextSingleConsumerResult` (d.ts 3533: only `fullStream`/`partialOutputStream`/`textStream`/`elementStream` projections plus usage/finish promises).
  - Its runtime (`dist/index.js` 7064–7096) uses a single reader with `highWaterMark: 0`, with no `tee`, and `cancel()` awaits `reader.cancel`. A second projection throws `AI_StreamAlreadyConsumedError`.
  - Native `timeout: {totalMs, stepMs, firstChunkMs, chunkMs}` (d.ts 987) and `maxOutputTokens` exist.
- **Arithmetic** for the LLM §6 charge formula at realistic stream shapes (see LLM-PF-H01).

**Not run:** any build, test, lint, Docker, image pull, SQL, provider or network call. Upstream image Dockerfiles for TMP-P01 and SeaweedFS were not re-fetched; this committee reuses the planner's pinned-blob reading and pass 01/02 evidence. DEV-D01-04 EXECUTION.md was read at task level only; DEV pass 02 and the owner-executed G01 receipt were reused. Source inspection is not behavior proof.

**Reused independent evidence (not re-audited, still valid at HEAD):**

- LLM passes 01–04
- USG passes 01–02
- AUTHZ pass 01
- ENT passes 01–02 and ENT-D01-01 readiness pass 01
- DEV E2 passes 01–02 and the G01 host receipt
- UI pass 01 and UI-D01-01 readiness

## 2. Overall architecture assessment

### 2.1 Professional baseline and verdict on the whole

| Concern | Mainstream baseline | Wave III selection | Assessment |
| --- | --- | --- | --- |
| LLM generation | Vercel AI SDK `generateText`/`streamText`, Zod output, `maxOutputTokens`, `abortSignal`/`timeout`, and a small caller-owned attempt loop | Native SDK; one private owner loop in existing `@offscreen/models`; no facade, no new package | **Conventional** for complete generation. **Not conventional** for the streaming resource envelope (LLM-PF-H01). |
| Provider spend | Reserve before send, settle exactly, never auto-retry an ambiguous effect; Postgres row locks/advisory lock; no external I/O in the transaction | Seven Drizzle tables, one advisory lock, `reserved→dispatch_committed` cutoff, one-use in-process permit, append-only observations, protected recovery | Heavier than a startup ledger, but each table maps to a named guarantee (pass 02). Proportionate for real money. Ratified. |
| AuthN / resource authorization | Session identity in the edge; resource checks in the owning domain service | AuthN actor ≠ payer ≠ beneficiary. Domain owners authorize, with no standalone authz package. ENT is pure eligibility only. | Conventional (policy in the domain, no central PDP). Correct separation. |
| Entitlement evaluation | Pure function over strict schemas | One `resolveEligibility` in the existing package; Zod strict; legacy untouched | Conventional and minimal. |
| Local services | Compose services, loopback ports, pinned digests, `.env` per checkout | Base PG-only Compose plus independently selected `compose.<svc>.yaml`, a launcher allowlist, hashed ACL/static IAM | Conventional. Object-store custody is heavier than usual (DEV-PF-M01). |
| UI | shadcn/Base UI source-consumed package, Tailwind, Next `transpilePackages` | Same | Conventional. Ratified; not re-reviewed. |

### 2.2 Dependency and ownership map

```text
                 AuthN (actor/session)              Domain owners (Story/Library…)
                        │ actor                           │ resource authorization (AUTHZ contract, in-domain)
                        ▼                                 ▼
  ENT (pure) ── resolveEligibility(account, beneficiary, capability) ──► descriptive evidence only
                        │                                  (no operation grants; no permit)
                        ▼ current authority via fixture callback only (C01 held)
  USG ── T0 open task envelope ─ T1 reserve physical attempt ─ T2 fresh ack → one-use permit ── T3/T4 settle/close
   │        (lock 714092631 first, then actor→payer→resource→grant roots; DB clock; no I/O under lock)
   │                                         │ permit (private, held until C01)
   ▼                                         ▼
  LLM (Models, private) ── logical attempts, deadline, validation, regeneration ─► native SDK call
                                            ▲                                     │
                                   AI: model objects, final wire, raw receipt ◄────┘  (C01/H01 held)
  DEV: Postgres (base) · Redis (05) · Temporal (07) · S3 (06) — dev-only, no consumer binding
  UI : design-system package → Web (transpilePackages)          Web↔API host TLS rewrite: DEV-04
```

**Single owner per responsibility.**

- Logical attempt (LLM) ≠ physical dispatch `usage_attempt` (USG) ≠ local POST count (fixture). Each is counted separately in LLM T01/T03 and USG G03.
- Money exists only in USG. LLM never computes affordability.
- ENT never mints authority.
- AUTHZ has no package.

No circular package edge:

- Models does not import Usage.
- Usage does not import ENT or Models.
- The migration tool gains exactly one edge to `@offscreen/usage/db`.

The only integration seam still to be built is C01, and it is explicitly held.

### 2.3 Design-for-change, independently derived

| Future change | Stable | Propagation | Verdict |
| --- | --- | --- | --- |
| Native tool calling / multi-step agent loop | USG per-physical-attempt permit; LLM logical-attempt counter | Each SDK step is a `doGenerate`/`doStream` call, so the per-call `wrapLanguageModel` middleware is the natural place to bind one permit per physical call. ENT/AUTHZ add tool-effect authorization in the domain. | Accommodated; the seam exists natively. E1's `isStepCount(1)` is a policy, not a lock-in. |
| Multiple agent types | Domain-owned prompts, schemas and validators; shared owner loop | A new agent supplies its own recipe; no new engine | Accommodated. |
| Another provider | AI model objects; provider-neutral loop | The new route needs its own wire/receipt/pricing proof in AI/USG | Accommodated. The typed V4 fixture already proves neutrality. |
| Images, audio, video | USG operation/attempt identity; PR-07 modality quantities | USG observations gain modality quantities; async job receipt | Accommodated without schema replacement (pass 02). |
| Durable execution (Temporal) | Absolute `deadlineAt`, stable task/attempt keys, idempotent USG commands | One Activity wraps one logical generation. DEV-07 supplies only a dev server. | Accommodated. AI H02 held. |
| Evolving permissions / operation grants | ENT strict schema refuses unknown grants; `requiredByPolicy:false` literal | A new grant kind is an additive ENT evolution plus a USG T2 lock root | Accommodated; fails closed today. |
| Realistic streaming (chat/narrative) | Owner loop, sticky preview cutoff | **The §6 R/W charge grows ~quadratically with output length** and must be replaced | **Costly lock-in; LLM-PF-H01.** |

## 3. Per-Design verdicts

| Design | Verdict | Reason |
| --- | --- | --- |
| **LLM-D01 E1** (unratified) | **DEFENDED for the narrowed E1: complete generation (text/object/array/choice), shared logical owner loop and isolated native harness. REVISE AND RE-DEFEND (focused) for streaming resource admission only (LLM-PF-H01).** Formal record: [LLM pass 05](../../other/2026-12-10--llm-d01-llm-execution/reviews/design-review-05.md). | Complete generation is the ordinary native SDK composition plus a minimal justified loop, so independently defended. Streaming direction, single-projection discipline and the preview cutoff are sound. The bespoke R/W envelope is not. |
| **USG-D01 E1** (ratified) | Preserved; no material defect | Anchors and census reproduced; canonical consistent. |
| **AUTHZ-D01 E1** (ratified, source-free) | Preserved; **no contradiction** with any Wave III Change | Spending/security/ENT canon after `4808315a5` is compatible (§1). |
| **ENT-D01 E1** (ratified) | Preserved | H01 correction is packet-local; the architecture is unchanged. |
| **DEV-D01 E2** (ratified) | Preserved. **TMP-P01 accepted** as a conventional correction within E2 intent (named-volume copy-up from the image user's home, no root/chown/custom image), subject to native T-G02. | Matches Docker named-volume initialization semantics. |
| **UI-D01 E1** (ratified, READY, commissioned) | Preserved; **custody confirmed** (§6) | Not re-reviewed, as instructed. |

## 4. Per-Change readiness verdicts (G0–G7)

| Change | G0 | G1 | G2 | G3 | G4 | G5 | G6 | G7 | **Verdict** |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UI-D01-01 | PASS | reused | reused | reused | PASS | PASS (custody) | reused | reused | **READY**, commissioned (unchanged). G02 dispatch census at dispatch. |
| ENT-D01-01 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | **READY.** ENT-R01-H01 **RESOLVED**. |
| DEV-D01-04 | PASS | PASS (no drift) | PASS (ratified; G01 PASS) | PASS | PASS | PASS (UI custody) | PASS | PASS | **READY.** |
| USG-D01-01 | PASS | PASS | PASS | PASS | PASS | PASS | PASS | PASS | **READY (dependency-gated):** G01 at dispatch; source joins only to `implementation/usage`; G03 native and G04 before main. |
| LLM-D01-01 | **NOT AUTHORIZED** (ratification) | PASS | **FAIL (streaming)** | FAIL T02, T03-streaming | PASS | PASS | FAIL T03 memory gate | PASS | **NOT AUTHORIZED + PLANNER-BLOCKED (streaming scope).** The provisional complete-only mapping (T01, T03 complete rows, T04) is sound and becomes READY after narrowed ratification plus the planner's T02/T03 split (§5). |
| DEV-D01-05 | PASS | PASS (one typo) | PASS | PASS | PASS | PASS | PASS | PASS | **READY (dependency-gated):** DEV-04 joined; R-G00 digest/advisory and CACHE `cache:*` confirmation. |
| DEV-D01-07 | PASS | PASS | PASS (TMP-P01 accepted) | PASS | PASS | PASS | PASS | PASS | **READY (dependency-gated):** DEV-05 joined; T-G00. |
| DEV-D01-06 | PASS | UNVERIFIED (C-G01 facts) | PASS on paper | PASS | PASS | PASS | Native feasibility indispensable | PASS | **EVIDENCE-GATED.** Not eligible for commission until C-G01 PASS and the OBJ agreement. Re-review is limited to clauses that C-G01 changes; none if C-G01 passes as written. |

### Per-Change notes

**ENT-D01-01.** ENT-R01-H01 is resolved. SOURCE-MAP §2.1 and §3 step 1 now:

- capture `getTime()` once;
- reject non-finite values;
- derive the ISO string from the captured value and validate it with the same canonical timestamp schema;
- return `invalid-time` before authority parsing.

PROOF §2 adds discriminating `+010000`/`-000001` negatives and `0000`/`9999`/ordinary positives, using an otherwise eligible never-expiring grant. T01/T02 cite this. The planner's Zod 4.6.5 probe confirms the fixtures discriminate (evaluator NOT RUN). No regression in unaffected tasks. First dispatch: owner commission, then PROOF §1 preflight, then T01 → T02 → T03.

**USG-D01-01.** Census and anchors reproduced. The packet is large (6 tasks, 31 paths), but the size is justified: splitting would ship a partially secured migration. `provisionExact` with exact role names is safe because DB integration tests run against an owned fresh target and refuse preexisting roles. First dispatch: commission, then G01, then T01. Shared lockfile: regenerate on the merged manifests and never hand-merge (§6).

**DEV-D01-04.** Ratified mechanism; owner-executed G01 PASS. There is no drift in host source since the observation. Web hunks are disjoint from UI's (§6). First dispatch: commission, then T01.

**DEV-D01-05.**

- The redis.conf/ACL settings and hashes-only ACL are conventional.
- An explicit `user` plus a tmpfs owner is correct for the pinned image.
- The base PG model is unchanged.

**DEV-D01-07.** TMP-P01 is accepted. T-G02 must prove that copy-up produces UID 1000 ownership on Docker Desktop WSL2; failure holds D only.

**DEV-D01-06.** The packet is internally consistent with the image facts: no `user:`, root entrypoint chown, no `-dir` override conflict. Readiness waits on C-G01 by owner decision.

**LLM-D01-01.** See LLM-PF-H01. T01 (`execute-generation.ts`) is independent of the guard and can proceed under narrowed ratification. Complete-mode harness rows need no R/W admission.

## 5. Findings

### Blocking (High)

**LLM-PF-H01 | HIGH | LLM-D01 E1 §6 *Bounded native streaming resources* and *Aggregate admission envelope*; LLM-D01-01 T02, T03 streaming rows, PROOF L-G01 memory gate.** The streaming lane reserves a derived "resource charge":

- `P=8N+32`, `V=2T+64`, `S=64V`
- `R=4 MiB+64(I+B+M)+2(P+1)S+H`
- `W=(P+1)V(Q+8)`

It also runs a host admission with two slots and charges quarantined slots in full. Its acceptance gate measures process `heapUsed`/`external`/RSS against 128/256 MiB. This mechanism has no professional precedent, and it is unnecessary.

**Evidence:**

1. **Native solution exists in the exact pin.** Pass 04 §2 attributes the residual retention to "ordinary SDK replay [that] tees one claimed projection and retains the other branch". Installed `ai@7.0.183` publicly exports `experimental_streamTextLowMemory` for exactly this case:
   - `dist/index.js` 7064–7096 has no `tee`: a single reader with `highWaterMark: 0`, and `cancel` awaits `reader.cancel` and rejects result promises.
   - `StreamTextSingleConsumerResult` (d.ts 3533) exposes one projection and no final-content getters.
   - A second projection throws.

   This natively enforces the design's own "one owned projection, zero getters/onEnd" invariant. Pass 04 dismissed it in one sentence ("not needed"), which was a correct observation only for the toy profile. Native `timeout.{firstChunkMs,chunkMs,totalMs}` covers stall and deadline, and `maxOutputTokens` bounds generation. Exact pinning (`7.0.183`) makes an `experimental_` export an acceptable dependency, with a compile-time failure on upgrade.
2. **The formula cannot evolve to the stated purpose.** The charge is quadratic in stream length (`(P+1)·S ∝ N·T`). With the selected I/B/M/H:

   | T / N | Charge R |
   | --- | --- |
   | 1,024 / 48 | 120.6 MiB (the selected profile) |
   | 1,024 / 256 | 549.6 MiB (a realistic ~4 chars/token delta stream of the same text) |
   | 4,096 / 1,024 | 8.3 GiB |
   | 8,000 / 2,000 | 30.7 GiB |

   The selected profile admits a 1,024-character output only if it arrives in about 21-character events. An ordinary OpenRouter-shaped stream of the same text exceeds the 128 MiB cap and is refused. Any chat or narrative workload, which E1 names as a first-class use (§1 table, "Chat / narrative typing"), is inadmissible. "Independently qualify larger bounds" cannot rescue a quadratic model on any host.
3. **Unreliable acceptance gate.** Process-level `memoryUsage()` high-water against a fixed envelope is GC- and environment-dependent. It is not a discriminating test of the invariant that matters: no unread retained branch and actual cancellation settlement.

**Consequence:** the shared Models policy would ship a bespoke admission subsystem that every future streaming consumer must replace, not extend. That is a costly rewrite of a foundation seam. Its gate can also fail or pass for reasons unrelated to correctness. This meets "materially disproportionate bespoke system… prevents safe evolution". The scope is streaming only; complete generation is unaffected.

**Required correction (planner and LLM designer, one focused amendment):**

- (a) Select `experimental_streamTextLowMemory` for the streaming lane, with exactly one projection: `fullStream` for text, `partialOutputStream` for structured. Keep native `onStepEnd` and `parseCompleteOutput` from the observed step, the explicit reader and abort ownership, and the sticky `previewAttempted` and one-outstanding-handoff rules.
- (b) Replace the R/W/P/V/S/W formulas, the two-slot charge admission and the quarantine charge accounting with simple hard caps checked before enqueue:
  - Keep the existing private `wrapStream` middleware (a conventional native seam), counting events, cumulative text code units, metadata bytes and raw body bytes, and refusing unsupported parts.
  - Add native `maxOutputTokens`.
  - Add native `timeout.{totalMs,firstChunkMs,chunkMs}` derived from the remaining deadline.
  - Add a plain bounded wait for the sink handoff.
- (c) Local concurrency belongs to the future host (an ordinary bounded semaphore or queue in the Nest/Worker composition root). E1 offline needs only "unconfirmed cleanup ⇒ refuse the next attempt in this owner loop", not a host capacity service.
- (d) Replace the memory high-water acceptance with discriminating behavioural proof:
  - one reader, no tee or second projection (assert `AI_StreamAlreadyConsumedError` on a second projection);
  - an over-cap event, byte or code unit aborts before SDK processing;
  - cancel reaches the underlying reader and body;
  - no handoff after a sticky stop;
  - a long realistic delta stream (for example 8k code units in token-sized events) completes within caps.

  Memory sampling may remain informational and non-gating.

**Closure:** revised E1 §6 streaming paragraphs, the LLM-D01-01 T02/T03/PROOF streaming rows, and a focused independent re-review limited to those clauses and the affected tests. No other LLM decision reopens. If the amendment is not wanted now, ratify complete-only E1 and hold streaming as a later evolution (§7, option B).

### Deferred (Medium / Low), with durable owners

| ID | Sev. | Scope / evidence | Disposition / owner / trigger |
| --- | --- | --- | --- |
| LLM-PF-M01 | Medium | LLM-D01-01 SOURCE-MAP: the owner-loop outcome union (`settled-held`, `settlement-unconfirmed`, …) and its "modeled financial-disposition port" are typed against a fixture, while USG-D01-01 defines the real `inspectOperation`/observation types in parallel. Semantic drift is possible before C01. | LLM + USG at the C01 joint Change. Map the LLM union to USG's exported types and statuses; no new LLM-side money states. Record in the Models README at T04. |
| DEV-PF-M01 | Medium | DEV-D01-06: custody JSON, generation IDs, fsync/rename, a lock file and a Desktop identity predicate exceed the conventional dev-S3 pattern (Compose named volume plus idempotent `CreateBucket` handling `BucketAlreadyOwnedByYou`). It is ratified H03 and evidence-gated, so it does not block. | DEV designer at the C-G01 checkpoint: confirm each custody element still earns its cost given C-G01 facts; prefer deletion over extension. Record in the `infra/development/README.md` limitations. |
| PORT-L01 | Low | Two exact Zod pins coexist (4.6.5 in ENT/USG, 4.6.7 in Models). No shared schema crosses packages today. | MONO catalog owner at the next catalog pass; no Wave III action. |
| DEV-R01-L01 | Low | DEV-D01-05 CHANGE anchor for root `package.json` is `419364dd5888`; actual is `419364dd5887…` (full `419364dd588777853ae7f3052e88ef1babfbd301`). A literal comparison would cause a spurious stop. | Planner corrects at R-G00 (editorial); executor compares the full ID from the USG SOURCE-MAP. |
| DEV-R01-L02 | Low | DEV-05 ACL grants the `cache` user only `get/set/del/ping/client|setinfo`. node-redis 6.4.0 may issue further connection commands (for example `HELLO`, `SELECT`), or need expiry options on `SET`. | Already inside R-G02's native handshake case. Adjust the ACL only through R-G02 evidence, never by widening to `+@all`. |
| Preserved | — | P-M01, P-L01, P-L02; ENT-R01-M01, ENT-M01/M02; USG-R01-M01–M03/L01; AUTHZ-M01/M02/L01; LLM-IR-M01–M05/L01; AI M01–M07/L01, PR-03/05/07/12; DEV M01–M03; UI R01-M01–M03, M04, L01 | Unchanged owners per the [handoff §7](portfolio-handoff.md#7-mediumlow-register-nonblocking-durable-owners). |

**Planner corrections assessed:**

- **TMP-P01** is accepted.
- **P-M01 disposition** is accepted: legacy migrators fail closed; no retirement without an explicit owner request.
- **USG G01 census** is reproduced exactly.
- **The ENT H01 correction** is accepted.
- **The LLM installed-seam check** is confirmed, but incomplete: it omitted the native single-consumer API (LLM-PF-H01).

## 6. Construction order, custody and held scopes

| # | Change | Entry condition (after this review) | Custody |
| --- | --- | --- | --- |
| 1 | UI-D01-01 | already commissioned; G02 at dispatch | Web deps, `transpilePackages`, Layout docs, eslint, lockfile importer |
| 2 | ENT-D01-01 | owner commission | entitlements only |
| 3 | DEV-D01-04 | owner commission | Web scripts, rewrite/resolver, command docs; no lockfile |
| 4 | USG-D01-01 | owner commission; G01 | lockfile (regenerate, never hand-merge); migration `0001` (stop if another migration lands first) |
| 5 | LLM-D01-01 | owner ratification (narrowed or amended), planner T02/T03 split or correction, commission | `packages/ai/models` only |
| 6 | DEV-D01-05 | 04 joined; R-G00; CACHE namespace; commission | root alias, launcher/config |
| 7 | DEV-D01-07 | 05 joined; T-G00; commission | launcher/config |
| 8 | DEV-D01-06 | C-G01 PASS; OBJ agreement; 07 joined; commission | launcher/config, object-storage script |

Order 2–5 is a cost preference, not a dependency: ENT, DEV-04, USG and LLM touch disjoint paths and may be reordered by the owner. DEV 05 → 07 → 06 is a real serialization (shared `config.mjs`, `dev-actions.sh` and tests).

**Custody confirmed:**

- UI and DEV-04 have disjoint hunks in `apps/web/{package.json,next.config.ts,README.md}`. The Design that reaches main second merges main and reruns both owners' focused checks.
- Only UI and USG write the lockfile, and it is regenerated with `pnpm install --lockfile-only --ignore-scripts` on the merged manifests.
- `0001` is the only migration.
- Generated output is never tracked. Executors use fresh linked worktrees: ignored residue exists at `packages/commerce/usage/{dist,node_modules}`, which is not a workspace.

**Held (unchanged):** AI/USG **C01 (Critical)**, LLM-IR-H02, AI H01/USG H01 legacy custody, AI H02/Worker/Temporal durable work, DBF-H03/G2, DEV C perimeter (C-G01), all native qualifications (USG G03, DEV R/T/C-G02/G03, LLM L-G01 runtime, UI G05) under their own authority. No paid, nominally free or external inference.

## 7. Consolidated owner decision briefing

**Scope:** Wave III at `b0b8c098713125778bc1779a51ef9df433914aed`. The decisions below are separate; none grants spend, live operations or deployment.

**Before → after if every decision is "yes":**

| Area | Today (source) | After Wave III construction (source; native proofs still separate) |
| --- | --- | --- |
| Entitlements | legacy V1 exports only | adds `resolveEligibility` (pure, strict); legacy unchanged (4 paths + README) |
| Usage | no workspace | `@offscreen/usage`: 7 tables, migration `0001` (revoked from runtime), private T0–T4, protected recovery; 31 paths |
| LLM | adapter fixture only | private owner loop in `@offscreen/models` plus a native harness. Complete generation: option A or B. Streaming: option A only. |
| Dev host | fixed ports, plain Web→API | per-checkout ports, host TLS identity, one native Next rewrite |
| Dev services | Postgres only | `pnpm dev:service redis|temporal` (05/07); S3 after C-G01 |
| UI | none | design-system package (already commissioned) |

**Decisions requested:**

1. **LLM-D01 E1 ratification.** Choose one:
   - **A (recommended).** Ratify E1 at `e2c486663` **excluding** the §6 streaming resource envelope, and direct the planner to amend streaming per LLM-PF-H01. Complete generation proceeds immediately; streaming follows after one focused re-review of the changed clauses. Cost: one small amendment. Benefit: a conventional streaming foundation that admits real chat-sized streams.
   - **B.** Ratify complete-generation E1 only; streaming becomes a later evolution. Cheapest now; delays streaming.
   - **C (not recommended).** Ratify as defended (pass 04) and accept LLM-PF-H01's quadratic envelope. This conflicts with the 2026-12-03 conventionality direction and would need rewriting for any real streaming consumer.
2. **Commission the READY Changes separately:** ENT-D01-01, DEV-D01-04, USG-D01-01, then DEV-D01-05 and DEV-D01-07 when their dependency gates hold. Each is offline/provider-free and joins only its Design target.
3. **USG G04 (at main integration, not now).** Accept that `0001` becomes reachable through `pnpm dev:migrate` in developer checkouts. Finance tables stay revoked from runtime.
4. **DEV.** When you want object storage, authorize C-G01 (disposable Docker Desktop fixture, synthetic credentials). Confirm the `cache:*` Redis namespace, or delegate it to CACHE. TMP-P01 needs no owner action; the committee accepts it.

**Risks if approved:**

- USG native G03 might expose installed Drizzle/FK/ACL behavior that differs from the source plan. The source stays on `implementation/usage`; there is no main exposure.
- DEV-07 copy-up could fail natively. That holds DEV-07 only.

**Not authorized by any yes:** provider calls, credentials, live DB migration, Worker/Temporal activation, legacy retirement, or main integration without the named gates.

## 8. Completion state

- Analysis completed.
- Verdict delivered and persisted by this reviewer to `main`, together with [LLM pass 05](../../other/2026-12-10--llm-d01-llm-execution/reviews/design-review-05.md) and one session entry.
- No candidate, packet or prior receipt was edited; prior receipts keep their original SHA identity.
- Owner ratification and commissions remain separate.
- No implementation commissioned.
- Any follow-up review is limited to the LLM-PF-H01 clauses (and to C-G01-changed DEV-06 clauses, if any).
