# Focused Corrective Implementation-Readiness Review | FPC-D05 Storyteller Mission E1 | readiness 02

**Batch verdict: READY.** ST-E1-IR-H01, H02 and H03 CLOSED at packet-readiness scope. 0 open Critical, 0 open High; no new substantive finding. Six Changes/16 cards retained. ST-E1-01 READY; ST-E1-02–06 READY (dependency-gated). Architecture remains DEFENDED and owner-ratified. Separate implementation commission, dependency release, actual component acceptance and joint activation remain required. No runtime proof is claimed.

## 1. Identity, authority and review boundary

| Field | Verified value |
| --- | --- |
| Repository | `DenisSkulovic/offscreen-rpg` |
| Planning/integration branch | `main` |
| Corrected frozen construction candidate | [`5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`](https://github.com/DenisSkulovic/offscreen-rpg/commit/5c8ff7ebd294d6894ddede4636bef8dda9bfc47a) |
| Observed remote main HEAD | `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a` at initial and final repository checks |
| Original reviewed candidate | [`5da8aa5effbf6300b89d554a13b5303d9b5aa82b`](https://github.com/DenisSkulovic/offscreen-rpg/commit/5da8aa5effbf6300b89d554a13b5303d9b5aa82b) |
| Original independent verdict | [readiness-01.md](readiness-01.md), retrieved at corrected SHA; blob `760a5277045a06ad9ecb319bad575c0c72262a66` |
| Ancestry | Original candidate is merge base; corrected candidate +9/−0 commits in GitHub comparison |
| Accepted architecture | [`37eb5d7a5dc8170a297913686c510122262cee92`](https://github.com/DenisSkulovic/offscreen-rpg/commit/37eb5d7a5dc8170a297913686c510122262cee92); [owner ratification](../../../../designs/open/storyteller-mission/OWNER-ACCEPTANCE.md), architecture pass 02 DEFENDED |
| Scope | `work/changes/open/storyteller-mission/`; focused corrective review of H01–H03 only |
| Role/date | Independent packet reviewer, 2026-11-30, Europe/Vilnius |
| Authority | Read-only review and artifact handoff, no implementation commission or live permission |
| Local state | Actual local checkout, dirty paths, unpushed refs/worktrees, installed tools not observable |

Read current AGENTS.md and CHATGPT.md; consulted applicable review policy, packet-readiness review, task execution, packet design, planner investigation, planning artifact quality, verification, work authority, knowledge recognition and session continuity routes. Applied the existing consequence-based blocking rule, impact-based re-review and separation of source gates, readiness, commission and acceptance. Prior independent evidence reused rather than rerunning the comprehensive review. The previous verdict is historical evidence, not an active competing construction contract.

The original-to-corrected comparison lists D05 CONSTRUCTION/PROOF/README, each affected task/source/proof route, 06 CHANGE, the added original verdict, parallel Design/session/Undertaking changes and a D05 BOUNDARIES link change. No changed Storyteller source, package manifest, lockfile, canonical NARRATIVE owners or applicable governing rules are listed. Group current state explicitly remains Proposed, correction pending independent review; this receipt does not mutate those registers. D05 normative architecture and prior ratification are preserved. Inspected the actual corrected group front door, construction and proof sections, all six TASKS/SOURCE-MAP/PROOF sets (16 cards), 06 CHANGE, NARRATIVE-V1 §§2–4, NARRATIVE-MISSIONS §5, owner ratification, group source map, actual manifest and TS configuration. No new full source census, comprehensive architecture analysis, build or behavior test was performed. The corrected receipt path did not resolve at the frozen SHA (contents lookup returned 404); custodian must verify absence and drift locally before applying add-only artifact.

## 2. ST-E1-IR-H01 | CLOSED | Phased internal decoder and refusal ABI

**Original consequence:** whole-input strict schemas and eager raw snapshots could preempt exact phase errors, inspect deferred data before delivery binding, or reject stage semantics before evidence. No exact private phase handoffs, raw fault classification or bounded release/header route were selected. The original High finding concerned packet determinacy, not an activated vulnerability.

**Verified repair:** [CONSTRUCTION](../CONSTRUCTION.md) §§1.1–1.3, especially §§1.2.1–1.2.2 (corrected blob `3be9b4a5fac295e106fc71c373ec593aa47974c4`), §§2–5 and corresponding task/source/proof routes. Aggregate DTOs describe successful values, not raw input parser ownership. No whole PrepareInput/TerminalDelivery/TerminalObservations deep safeParse at entry. Named relative-module-only parsers consume already captured Plain; capture owns reflection, bounded detached snapshot and shared byte accounting. `NarrativeFault` carries one selected RefusalCode. Unexpected invariant failures fail closed as invalid-content, not a way to satisfy an expected specific refusal. No raw private error or partial body returned.

### Private capture and parser boundary

- 01 T01 `contracts.ts`: Plain, NarrativeFault, exact public and internal DTOs, strict detached phase parsers, lookup pin distinct from resolved ReleasePin, purpose missingMaterial result, mapped shape/upper-bound codes. No import back into capture/commitment modules. No Zod first-issue public category selection.
- 01 T02 `capture.ts`: exact `readRecordShell`, `recordFramingBytes`, `snapshotPlain`, `captureField` signatures and return types; `commitments.ts` remains fixed tuple codec. Check proxy (including revoked) before reflection, exact ordinary/null record or dense ordinary array prototypes, exact own enumerable data descriptors, no symbols/accessors/extra fields; array length and count bounds, cycle/depth 24, scalar/number checks, deterministic record traversal. Shell is a fresh null-prototype own-data record with only deferred descriptor values; it is deliberately not a recursive safe value. Top-level unsafe descriptor is an envelope failure, nested values are not touched until their phase. No caller getter, trap, iterator, toJSON, valueOf or coercion. No claim of allocation-free enumeration or hostile-process sandbox. Compact JSON framing, scalar UTF-8/escape count and remaining-budget checks precede unsafe/unbounded encoding. Field cap and aggregate cap select the specified code, including local-cap tie, and preserve original root depth. No reuse of a failed budget.
- 02 T01 `content.ts`: L1 snapshot cap 512 B, strict syntax, unknown well-formed pin distinct from malformed pin; exact immutable release and internal invalid-content check; detached public result. `resolveRelease` consumes the detached lookup pin. No latest lookup.
- 03 T01 `projections.ts`: detached projection context, exact phase-dependent semantic faults, registry ownership and all initial (including omitted) consultation records. 03 T02 `prepare.ts`: `prepareValidated` returns private PreparedContext, public wrapper returns detached preparation only. P0–P4 schedule owns shallow envelope, shared 512 KiB raw budget, base group, policy/direction/material, projections, release, descriptors and pack. Explicit missing material is distinguished from malformed supplied value. P-specific local 4 KiB cap and consistency refusal are invalid-capture; shared aggregate cap remains limit-exceeded where it is the limiting bound. Successful tuples/pins and purpose/pack/registry semantics unchanged.
- 04 T01 `terminal.ts`: `BoundDelivery` holds only exact matched scalar IDs, deferred candidate value and observation shell plus header byte count. Commitment bounded and compared by exact bytes and digest before shallow delivery/observation association. Known-key framing and valid scalar headers <=1 KiB each; candidate key required for completed, forbidden for non-success. No nested capture on mismatch or matched non-success. `parseWriterCandidate` performs I2 only (20 KiB raw and canonical bounds, strict detached shape and duplicate checks).
- 04 T02 `observations.ts`: `bindObservations(context,bound,candidate):BoundObservations`, `resolveEvidence` exact ordered E. I3 starts one 128 KiB raw observation budget with prior header charge, verifies outer binding. I4 captures/validates late rows and combined registry then resolves evidence. Only I5 captures stage and artifact aliases, reassembles fully detached observations and checks the exact 64 KiB canonical tuple cap. Earlier evidence failure is not displaced by later malformed stage or later aggregate overflow. Full cap is indispensable on success. Outer stageId mismatch is delivery-mismatch, nested stageId mismatch selection-mismatch. No deferred raw reference leaves bound observation result.
- 05 T01 `selection.ts`: only detached I5 values; I6 stage/fence/state/alias/capability/path/version/provenance semantics. 05 T02 `interpret.ts`: exact I0→I6 orchestration using selected outputs, no extra prewalk, sanitized faults, fixed private body tuple and 64 KiB body cap. No authority, mutation, repair, retry or publication.

### Corrective phase simulation (contract inspection, not executable tests)

| Discriminator | Expected phase/result |
| --- | --- |
| Malformed/oversized release pin versus syntactically valid different pin | L1 invalid-capture versus unknown-release |
| Missing purpose/orientation with preceding phases valid versus malformed present value | P3 missing-material versus P1 invalid-capture; explicit empty orientation valid |
| Missing orientation + malformed descriptor | P3 missing-material before descriptor traversal |
| Contradictory P + malformed descriptor | P1 invalid-capture |
| P local cap exceeded; ordinary raw aggregate overflow | invalid-capture at P local limit; limit-exceeded at aggregate limiting budget |
| Wrong descriptor guidance type/hash versus valid text over bound | P3 capability-mismatch versus limit-exceeded |
| Commitment canonical bytes or digest wrong | I1 delivery-mismatch |
| Wrong delivery ID with getter/proxy-bearing nested candidate/deep observations | I1 delivery-mismatch, no deep capture |
| Matched non-success with malformed deep values | I1 non-success, no nested capture |
| Own candidate/stage field accessor on envelope, even non-success | I1 delivery-mismatch; descriptor check without getter |
| Completed matched malformed candidate + bad later evidence | I2 malformed-proposal; later data not captured |
| Raw candidate >20 KiB | I2 limit-exceeded |
| Valid candidate + mismatched outer scope/stageId | I3 delivery-mismatch |
| Valid candidate + bad late slice digest + malformed stage | I4 evidence-mismatch |
| Valid evidence + malformed nested stage/foreign nested stageId | I5/I6 selection-mismatch |
| Valid evidence + oversized remaining raw observation or fully valid canonical tuple >64 KiB | I5 limit-exceeded; never body success |

The grouped base raw capture order and detached parse order are selected in §1.2.1; raw/shape/bounds/semantic order and explicit phase priority are not delegated. I4 before I5 is the necessary equivalent ordered implementation of the accepted evidence-before-stage rule; aggregate observation measurement no longer implies early stage rejection. The precise codes added for previously ambiguous combinations are construction refinements consistent with NARRATIVE-V1 §4, not new public codes, encodings or authority. Keep those selected semantics in code-adjacent ownership before packet retirement per current group checkpoint.

**Ownership and regression verdict:** 01 T01/T02, 02 T01, 03 T01/T02, 04 T01/T02, 05 T01/T02 and their test owners have compatible exact source routes and bounded handoffs. No circular import or cross-owner edit required. Defensive guard contract remains local validation, not authentication. No successful encoding or delivery identity change. No residual High finding. Actual behavior remains NOT RUN and is assigned under H02/ST-A.

## 3. ST-E1-IR-H02 | CLOSED | Actual public-boundary defensive proof

**Original consequence:** primitive/helper tests could pass while raw public wrappers violated trust and refusal order, and compiled subpath smoke tests could not establish that the actual exported functions were tested.

**Verified repair:** [group PROOF](../PROOF.md) §3 (blob `4b59c62e54020ad68ae6b6e1b2af13416f3b5890`), §4 and matching six constituent PROOF/SOURCE-MAP/TASKS routes. Each public refusal must deep-equal `{status:'refused',code:<selected literal>}` with no value/body/diagnostics or side effects. Counters for hostile access/traps/iteration/coercion/toJSON/valueOf remain zero; revoked proxy refuses without throw. Exact earlier code plus no effects discriminates a safe but impermissible eager traversal as well as an actually invoked getter.

| Card / actual route | Corrective proof assignment inspected |
| --- | --- |
| 01 T03 `narrative-v1-contracts.test.ts` | Primitive framing, shared budget and cap tie, depth, deferred shell, own accessor, hostile values, detached copy/bytes; retained independent codec vectors. |
| 02 T02 `narrative-v1-content.test.ts` | Direct actual `getNarrativeRelease` import from content.js; valid detached pin, wrong shape/type/digest, overflow, proxy/accessor, custom/extra array property, exact invalid-capture versus unknown-release and zero invocation. |
| 03 T03 `narrative-v1-prepare.test.ts` and shared fixtures | Direct actual `prepareNarrative` import; hostile base/deferred fields, symbol/extra/nonenumerable/sparse/cycle/Unicode, aggregate and local bounds, absent versus malformed material, policy/descriptor and mixed-fault precedence, successful independent preparation vectors. Frozen specimen anchors now include 156–160 and 228–230; fixture owner remains 03. |
| 04 T03 `narrative-v1-terminal.test.ts` | Actual internal header/candidate/observation phase functions; mismatch/no-deep-access, matched non-success, own-field accessor, candidate/raw limits, evidence-before-stage, canonical/raw observation limits, positive and both crossed source histories. |
| 05 T03 `narrative-v1-interpret.test.ts` | Direct actual public prepare/interpret wrappers; wrong preparation/commitment bytes/digest, cross-delivery, non-success and hostile nested stage/candidate/late evidence, mixed faults and exact category, both crossed source and artifact histories and correct counterparts, replay, detachment, independent body commitments. |
| 06 T02 `narrative-v1-export.test.ts` | Actual `createRequire(__filename)` resolves compiled self-subpath; exactly three enumerable runtime keys, strict identity to the direct compiled content/prepare/interpret imports, three supplemental null-input routing negatives. All six new suites and legacy tests run, not helper-only or smoke-only acceptance. |

The raw preparation/observation overflow examples use otherwise valid earlier phases and a deliberately oversized scalar in the applicable later subtree, not an impossible fully valid over-limit input. The canonical observation overflow example uses at least five distinct valid late records with 4096 astral scalars (16 KiB each), exact range/hash/grants and selected library.read, empty evidence/selection and valid stage; >64 KiB canonical and below 128 KiB raw. Registry validates every late row even unused. Thus both raw and canonical caps have separate discriminators. Original successful vectors remain independent literals; no specimen function imports for expected values. Test-only counterpart data does not assert real D02 authority or D06 authentication. No extra suite, Change, real execution engine or broad adversarial framework added. All proof assignments are source commitments; actual execution NOT RUN.

**Verdict:** no remaining proof ownership gap for the original H02. Compiled strict function identity binds the direct-wrapper tests to the real subpath, with actual suite execution required before 06 join. No residual High finding.

## 4. ST-E1-IR-H03 | CLOSED | ST-E1-06 dispatch transition

**Original consequence:** T02 simultaneously required T01 completion and the absence of the very export created by T01. This made final acceptance unreachable under literal dispatch rules.

**Verified repair:** [06 TASKS](../2026-11-30--st-e1-06-package-acceptance/TASKS.md) T01/T02; corresponding CHANGE, SOURCE-MAP, PROOF, group README, CONSTRUCTION §6 and group PROOF §4. Separate Change-entry and card-entry predicates are now explicit. Actual manifest re-read at candidate and original SHA: identical blob `6690b4501c35646ae9c3d69593fcb6bac8f50546`. Existing 17 named legacy exports, scripts build=tsc/typecheck=tsc --noEmit/test=node --test dist/test/*.test.js, dependencies @offscreen/usage-policy, @offscreen/game, zod 4.6.5, @offscreen/story-interface; dev dependencies @offscreen/config, @types/node 22.20.3, TypeScript 5.9.3 all preserved. Actual package tsconfig uses NodeNext, rootDir '.', outDir 'dist', includes src/test TypeScript; no package type module, so selected CommonJS output and createRequire(__filename) route coherent. Actual base TS config strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes unchanged. Lock importer and consumer obligations reused from readiness 01/M01 census and unchanged comparison; actual future compiled resolution/lock comparison remains assigned ST-A9.

### Dry dispatch (predicate simulation, no source changes)

| Boundary | Required state and allowed action |
| --- | --- |
| 06 entry/T01 | 01–05 exact joined receipts intact; no `./narrative-v1` export or new index; readiness/commission and ownership verified. Write only package.json and src/narrative-v1/index.ts. |
| T01 completion | Exactly one new subpath `./narrative-v1` with types `./dist/src/narrative-v1/index.d.ts` and default `./dist/src/narrative-v1/index.js`; exactly three named runtime functions plus type-only DTOs; all 17 legacy exports and other manifest/dependency/lock obligations unchanged. Record source receipt in same Change worktree. |
| T02 entry | T01 source receipt complete, predecessor receipts intact, selected export/index PRESENT; no requirement that 06 itself has joined. Write only test/narrative-v1-export.test.ts. |
| 06 assembled proof | Parent/acceptance lead on exact committed assembled `change/st-e1-06-package-acceptance` HEAD before Change join. All ST-A1–A9 required. |
| 06 join | Only after successful assigned proof and verified affected tree under normal serialized implementation branch lifecycle; changed evidence stops join or requires affected reproof. No automatic main join or owner acceptance. |

The new compiled closure is exact: TypeScript AST traverses literal import/export/require edges, normalized relative paths restricted to dist/src/narrative-v1, no nonliteral/dynamic/unexpected edges; only node:crypto, node:util, pinned zod external leaves. Require actual index/prepare/interpret visits and exact subpath resolution. Preserve old exports without invoking providers. No broad builtin allowance.

**Verdict:** T01 postcondition satisfies T02 entry rather than contradicting it. No self-join, early integration, extra approval, new dependency or premature execution introduced. H03 CLOSED. Actual manifest modification/compiled closure tests remain NOT RUN.

## 5. Preserved evidence and deferred findings

Original readiness 01 unaffected source/contract/dependency findings retained. Original-to-corrected CONSTRUCTION and PROOF SHA-256 literal sets compared independently: identical across both revisions. Independent prior arithmetic verification remains valid evidence for those exact vectors, not a new execution result. Preserve all six exact asset digests (CONSTRUCTION §2), manifest `28f67886c7284d82b1ca0a8bb839a5b94fb5ee8724982aecda566cc4bb69cf22`, opening 3402 B preparation `e95c3e77866b66047d579fa1091d516b21e15fc2637bba59a78c82c6f0a9a8d0`, body `e0b05ff0ee8c2a0702453a1e9338e49657b8c295ef8f4a1d5779c8752ab86948`, continuation 3567 B preparation `56fdc7e5747034bfcea1bf0538c2bec9a3ffa65c350634653dea6d99f2e89d4b`, body `9b9a10ec141e61daa504c865167d64e075a4c5b92633e3a93af3c1b7806927c8`, stress 31916 B with four of eight optional projections. Exact byte/count values in corrected PROOF remain unchanged. No golden regeneration or normative tuple change is authorized by this receipt.

| Prior finding | Disposition / destination |
| --- | --- |
| ST-E1-IR-M01 (Medium) | Retained, nonblocking: constituent SOURCE-MAP headers still stale about M01 census; group authoritative receipt and task prerequisites clearly reconciled. Existing source map owners reconcile before retirement. No repeated census solely for wording; compiled ST-A9 remains. |
| ST-E1-IR-M02 (Medium) | Retained as original historical finding/disposition; corrected 03 T03/SOURCE-MAP now include missing frozen specimen anchors. Residual fixture-only active-artifact row documentation stays with 03/05 test owners; no change to independent expected commitments. No additional gate. |
| ST-E1-IR-L01 (Low) | Retained deferred: older planning baseline/status boilerplate; current group state clear. Existing group/constituent owners reconcile during archival. |

All original architecture ST-E1-AC-M01–M06 and AC-L01–L03 remain retained exactly under architecture pass 02 and `packages/storyteller/NARRATIVE-INTEGRATION.md` §6. M01 source census reconciled, compiled closure pending; M03/M05 selected minima and bounded shapes fixed with actual component proof pending; M02/M04/M06/L03 joint integration holds; L01 historical workflow anchor and L02 independent asset-versus-recipe distinction preserved. No new Critical/High/Medium/Low finding identified in focused scope. Historical Medium/Low dispositions do not block dispatch and do not require another review cycle.

## 6. Individual Change verdicts and cross-Change readiness

| Change | Verdict on corrected SHA | Cards | Source predecessors / retained assigned gate |
| --- | --- | ---: | --- |
| ST-E1-01 local contracts | READY | 3 | None; source-only, A1/A8 downstream at 06 |
| ST-E1-02 profession release | READY (dependency-gated) | 2 | 01; source-only, A1 at 06 |
| ST-E1-03 mission preparation | READY (dependency-gated) | 3 | 01, 02; source-only, A1–A4/A8 at 06 |
| ST-E1-04 terminal evidence | READY (dependency-gated) | 3 | 01, 03; source-only, A5/A6/A8 at 06 |
| ST-E1-05 private body | READY (dependency-gated) | 3 | 03, 04; source-only, A5–A8 at 06 |
| ST-E1-06 package acceptance | READY (dependency-gated) | 2 | 01–05; assembled actual A1–A9 before its join |

All six serial card queues remain unchanged in identity/count/ownership topology. The dependency path 01→02→03→04→05→06 is genuine; no artificial parallel wave or additional Change. First legal dispatch after custodian persistence, readiness state reconciliation and explicit commission is 01 T01 in its authorized Change worktree from verified `implementation/storyteller-mission`, created only under commission from reconciled main. Predecessor receipts and actual source postconditions gate subsequent cards/Changes, not packet readiness. Shared acceptance remains one package run, not repeated builds per child. Original comprehensive submission scale/mandatory route assessment retained except added targeted phase/proof sections; affected task anchors directly name bounded phases and proof rows. No new size inventory or timing measurement; no unbounded rediscovery assignment found. No claim of measured implementation cost.

## 7. Actual proof and authority remain separate

ST-A1–A9 all NOT RUN against package source. 01–05 source-only joins on implementation branch do not establish behavioral acceptance. Acceptance lead runs from repo root on exact committed assembled 06 Change head with installed pinned tools:

```sh
pnpm exec turbo run build --filter=@offscreen/storyteller
pnpm --filter @offscreen/storyteller typecheck
pnpm --filter @offscreen/storyteller test
```

All exit 0, all six new test suites plus legacy tests actually execute, exact compiled subpath/three function identity and closure verified, old exports and relevant manifest/lock importer retained. Record SHA, command, versions, exit and actual counts; 120s per focused command when WSL timeout used, stop and diagnose once on failure, no install/upgrade/bootstrap or broad test swarm. Exact target Node 24 design specimen separately assigned as fixture-only evidence; not package proof. No source-only main join. Owner component acceptance and ordinary integration reconciliation are separate.

ST-J1–J4 NOT RUN and held under permanent owners: Core typed recipe/descriptor execution (J1); actual D04/D02/D06 capture, delivery/provenance/invention, body/seal/terminal/publication correspondence (J2); authenticated custody, disclosure, approved inference budget, settlement/recovery and historical release (J3); FPC real supported-stack joint flow and separately authorized guarded writing/creative evaluation (J4). No requirement to build or exercise those integrations before packet readiness. No authority or financial eligibility inferred from local hashes/observations. The owner ratification remains architectural, not execution commission.

## 8. Conclusion and custodian handoff

Complete corrective batch verdict READY on `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`: H01–H03 closed, 0 open Critical/High. Preserve original independent verdict and deferred findings. No further corrective packet review is required for unchanged affected scope. Custodian persists this complete verdict unchanged at `work/changes/open/storyteller-mission/committee/readiness-02.md`, verifies current branch/HEAD, affected-path drift and local dirty state, and reconciles readiness status under existing authority. No remote mutation, branch creation, implementation, commissioning, paid inference, native operations, deployment, package build/test or runtime fixture execution performed. This artifact adds only the review receipt; it does not edit construction, group register, task status, source, queue or shared session file. Add-only patch check is a local scratch patch-format/application check, not a test of the repository's actual worktree. No permission to overwrite parallel work.

### Proposed session continuity entry (not persisted)

**FPC-D05 corrective readiness 02:** exact candidate and observed remote main `5c8ff7ebd294d6894ddede4636bef8dda9bfc47a`; original independent readiness `5da8aa5effbf6300b89d554a13b5303d9b5aa82b` reused. READY, H01–H03 closed, 0 open Critical/High; six Changes/16 cards, 01 READY and 02–06 dependency-gated READY. Prior 2 Medium/1 Low and architecture 6 Medium/3 Low retained as above. Exact phase capture/refusal ABI, actual public-function proof route and final T01/T02 transition reconciled. Golden commitments unchanged; architecture ratified at `37eb5d7a5dc8170a297913686c510122262cee92` preserved. ST-A1–A9 and ST-J1–J4 NOT RUN. [Verdict](../changes/open/storyteller-mission/committee/readiness-02.md) for custodian persistence and readiness reconciliation; separate owner commission required. Preserve parallel work; no runtime operations.
