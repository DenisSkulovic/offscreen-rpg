# OBJ-D01 | Independent architecture committee | pass 02

- Date: 2026-12-04 (Europe/Vilnius)
- Role: independent design reviewer, separate from the correction author
- Repository: `DenisSkulovic/offscreen-rpg`; integration and candidate branch `main`
- Frozen candidate: `0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc`, `work/designs/open/object-storage/E1.md` (blob `c3eb21a5bd3f3873427e5335fba69108bc10819a`)
- Observed integration: `110ec3593ba504df6e6c29ed1857d62e2f3b2813`, one descendant commit, WIKI-D01-only changes; no material impact.
- Previous independent verdict: [pass 01](pass-01.md), frozen `e1cd343829cb9c2caf7b24e99c1668baa79974ba`.
- Scope: OBJ-C01-H01 correction, incorporated clarifications and changed DOC source order only; reuse unaffected pass 01 evidence, conclusions and exclusions. No new provider selection or held infrastructure realization review.

## Verdict

**DEFENDED** for the selected bounded package architecture and the adequacy of the existing exclusion gates. **OBJ-C01-H01 RESOLVED at design level.** No new Critical, High, Medium or Low findings; zero open Critical/High findings in this scope. The four previous Medium findings and one Low remain nonblocking with their original durable owners; the proposal now incorporates their inexpensive clarifications. Implementation and native proof remain unperformed. Owner ratification of the exact corrected candidate is the next decision; this receipt is not that ratification or a Change readiness/commission decision.

## Evidence and impact boundary

Read current AGENTS.md, CHATGPT.md, applicable review policy, architecture boundaries, target-driven renewal (focused subsequent review), stack-server, session and commit policy, planner artifact handoff and repository handoff engine/contract. Read corrected E1 and previous independent receipt. Compared original frozen candidate to corrected candidate: seven descendant commits; affected paths are design/committee, DOC source custody/packet and navigation/session records, with no affected OBJ/DOC executable source or SDK lock changes in the returned compare. Compared corrected candidate to observed main: one WIKI-D01-only commit. Re-inspected `object-storage/src/object-storage.ts` (readBoundedBody/readAsyncChunks/assembleByteChunks), `s3-object-storage.ts` (get/putIfAbsent/storageKey/isNotFound), runtime barrel, manifest, relevant bounded-body/S3 unit cases and local fixture; DOC origin/readback anchors and existing actual fresh-process portability test. Read current selected DOC CONTRACT, dossier, CHANGE, SOURCE-MAP, PROOF and relevant TASKS clauses, plus the explicit custody and correction session entries. AWS SDK pin remains 3.922.0; relevant lock entries from pass 01 remain present. Unaffected native SDK and SeaweedFS evidence, infrastructure/authority assessments and design-for-change conclusions from pass 01 retain their original scope, not new runtime evidence. Local dirty paths, other worktrees, actual installed dependencies, resource inventory and runtime unobserved. No source or canonical edits, build, package tests, provider calls, benchmark, deployment or other live operations.

## OBJ-C01-H01 | HIGH (resolved)

Actual old `readAsyncChunks` and `readWebStream` retain an array of chunks then `assembleByteChunks` makes a separate output. The corrected controlling E1 paragraph replaces that algorithm, rather than counting bytes more carefully around the same retention pattern. Native Node Readable async iteration and ordinary Uint8Array allocation/copy are the conventional small solution for the real bounded-byte invariant; native whole-body conversion or Buffer.concat over accumulated chunks is not adequate. No new abstraction/dependency or API is justified.

| Requirement | Independent disposition |
| --- | --- |
| Known length | Validate nonnegative safe integer before allocation, including zero; over-cap is too-large. Allocate exactly declared length. Malformed present length is unavailable, not unknown. |
| Unknown length | Allocate exactly caller cap (validated 1..32 MiB), count actual bytes, never grow a chunk collection. |
| Per-chunk checks | Require byte array (Buffer accepted as Uint8Array); check actual cumulative cap first, then declared length, then copy immediately. Cap excess is too-large; below-cap declaration overrun is unavailable; no string/object coercion. |
| EOF and exact output | Clean EOF, declared-length equality and no abort/stream failure. Known or full-cap output returned directly. Unknown short output uses exact-size Uint8Array.slice, including zero; no view retaining capacity or exposing unwritten bytes through .buffer. |
| Retention | One owned destination <= cap during assembly; unknown short copy adds less than cap transiently (<= 2x cap, <= 64 MiB per max-cap read). Fragment count does not multiply retained adapter allocations or metadata. Current input chunk/backing allocation and SDK/socket/allocator/runtime overhead are explicitly outside this bound; caller owns aggregate admission and returned-result retention. No process-wide RSS promise. |
| Cancellation | Reject pre-abort; deadline begins before SDK dispatch, combined caller signal passed to send. Attach body abort listener and recheck signal across header/listener race. Reject/destroy invalid, oversized or aborted body, await owned local settlement, clear timer/detach listener in finally. No detached Promise.race; abort does not establish remote noncommit. Body errors never become missing. |
| Discriminating proof | Lazy fragmented Node Readable, known/unknown length, small backing views, exact payload and exact backing length, cap/declaration mismatches, malformed lengths/chunks/body, truncated and zero result, oversize variant and abort before EOF. Inspect actual assembly for single destination, optional one short-result copy and no retained per-chunk references/metadata. No synthetic preallocated list or flaky exact RSS test. Native timing, checksum and resource behavior remain separately qualified. |

The bound is on adapter-owned payload storage, not total process memory or instantaneous allocation reclamation. For DOC's 1,114,112-byte read cap, the corresponding assembly bound is 1,114,112 bytes, with a transient short-copy bound <= 2,228,224 bytes per read; known-length success needs no final copy. This does not constitute a measured heap/RSS result or a multi-operation host limit. Implementation proof must reject regressions that return a subarray retaining unused capacity, accumulate chunks despite passing correctness tests, accept a malformed declared length, or resolve before rejected/stalled body settlement. Native SDK/transport settlement remains a qualification question; no new local retry engine or exact wall-clock SLA. H01 is resolved because the design now specifies the required algorithm, memory boundary and falsifiable proof; actual source remains old and unqualified. No additional H01 correction/re-review loop is justified absent material drift.

## Incorporated nonblocking clarifications

| Existing finding | Impact disposition and durable owner |
| --- | --- |
| M01 retry/deadline | Explicit standard retry mode/max attempts, pre-abort/header race, actual settlement and no exact wall-clock promise. Preserve native stalled headers/body/retry and shutdown evidence in OBJ README/native qualification; unsupported behavior blocks native adoption. |
| M02 fixture limitations | Testing-only filesystem adapter; pre-abort/cooperative checks where supported, no claim of interrupting already-dispatched filesystem calls, no IAM/metadata/durability equivalence. OBJ README/testing export and DOC portability proof. |
| M03 key identity | Preserve old effective trim/trailing-slash prefix and exact full key <=1024 UTF-8 bytes; new canonical config cannot rewrite admitted namespaces. OBJ README and source cutover tests. |
| M04 checksum/logging | Native pinned SDK defaults, zero/binary data, integrity failure if supported, no silent disabling; no raw keys/causes/signatures/payload logs. OBJ README and joint native qualification. |
| L01 result wording | Acknowledged conditional acceptance; already-exists not attribution/equality, including after lost response and retry. OBJ public type comments/README. |

No new finding or blocking review loop for these five items. G02 explicitly records disabling auto-create for explicit bootstrap and non-S3 internal endpoint exposure/isolation. This is a later exact realization/proof requirement, not a deployment decision made by this receipt.

## DOC dependency and custody reconciliation

The ratified DOC v2 contract and current DOC-D01-01 packet agree: one server-only byte-origin port, `text-versioning/v2/` namespace distinct from old v1, unchanged 1,114,112-byte physical cap, logical verification/readback owned by DOC, not OBJ. No contradiction with the corrected buffering/settlement contract. Previous historical H01 wording is superseded by explicit owner clean-slate source disposition (DOC dossier, CONTRACT and custody entry): **DOC-C01-H01 resolved for active source replacement only**. Existing v1 objects, branches, refs and recovery history untouched; no physical absence inferred, deletion/migration/conversion/cleanup authority or compatibility fallback implied. Contrary concrete active retention/caller evidence stops affected source work. DOC-C01-H02 remains actual corrected OBJ native qualification dependency; neither this verdict nor offline source tests releases it.

Actual v1 portability fixture currently imports LocalObjectStorage from package root (line 12), constructs child compiled storage URL via relative dist/index.js (line 18), and imports that supplied URL in child (35–36). Its trace fixture also calls local exists; fixture-only exists may remain as required until census. The ordered source transition is coherent and avoids competing writes:

1. OBJ planner completes G01, obtains readiness/commission; OBJ owns declaring `./testing` with built entry/types and updating both parent import and fresh-child URL using native `import.meta.resolve('@offscreen/object-storage/testing')`, plus affected OBJ tests and callers. Root fixture export may retire only after caller transition. Keep existing v1 fresh-process proof and correct behavior through the coherent source join.
2. Verify integrated OBJ source postcondition on main (actual export resolution, existing v1 portability, port/error compatibility). DOC starts from that main only after separate readiness/commission; DOC owns subsequent rename/adaptation of fixture to v2. No competing edit, intermediate broken workspace, temporary bridge or native proof prerequisite for offline source dispatch.
3. Native joint acceptance separately requires H02 and G02/G03 actual authorized pinned provider/SDK proof. No app activation before its own authority and prerequisites.

This review is not an independent readiness verdict on DOC-D01-01; it checks only changed OBJ/DOC dependency ordering. If the sequence changes materially, reconcile before dispatch rather than ask an implementation agent to invent a cutover.

## Gates and downstream boundary

- G01: exact tracked/in-flight source/caller/export/fixture/verifier census and safe order before OBJ packet readiness. Owner OBJ planner with DOC custodian. Reuse verified evidence but do not infer exhaustive census from remote search or DOC's scoped grep.
- G02: separately planned DEV/INFRA optional service realization, native bootstrap, credentials, explicit auto-create setting, network/non-S3 access boundaries, legacy custody and authorization. Source-complete DEV/INFRA baseline is not native qualification. No mandatory DB-only dependency or new service framework.
- G03 / DOC-H02: actual pinned native race/winning bytes, missing vs unavailable, cancellation/settlement, checksums, private scoped permissions/isolation, persistence, no overwrite and no unrelated startup requirements; follow pass 01 and corrected E1 native proof. Failures stop activation rather than downgrade guarantees, switch providers or invent locks.
- G04: legacy estate and future media/multipart/browser transfer, hosted production, destructive operations, migration, GC/retention all excluded. Preserve old physical/recovery custody independent of DOC active-source disposition.

## Closure and authority

Focused analysis complete; verdict delivered for authorized custodian persistence. Ratification separate. No commission, source acceptance or runtime qualification. After receipt is persisted against this frozen candidate, owner may ratify bounded package evolution; then exact source packet planning with G01, no repeated full committee. Durable owners from pass 01 preserved. Unrelated descendant commits and mechanical archive-link changes do not rebind evidence or require a new review; materially changed candidate, source/contract dependencies, custody or authority do. Local worktree and resource state unobserved; runtime tests NOT RUN. Only the new committee receipt and independent session entry are supplied for persistence; no candidate/canonical/packet changes.
