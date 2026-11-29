# E5 | Diagnostic baseline and realization decisions

**Observed revision:** `f0f842241e1787b22faf89bf257f5e42325e9d83` (clean `wiki.route.v2` and `wiki.health.v1` reports; owner-run WSL collection).
**Reconciled main:** `0d3752621e9b5c144d44ec675c7406ce003e3827`. GitHub comparison: ahead, changed Design catalogs, campaign-scene-authority activation and First Playable UNDERTAKING only. These are concurrent owner work, not E5 write authority. Rerun affected diagnostics at realization baseline and final join; do not label this capture as the newer SHA.
**Raw evidence:** owner-provided `e5-baseline-f0f842241e17.tar.gz`, SHA-256 `cabde823d21e101d2651a4ec93510610cef4646138cbe4b3e5b522079a8cf278`. Retain the original capture; this is a compact derived receipt, not a replacement for the raw evidence. ChatGPT parsed archive members directly, no local repo execution. No implementation or ratification here.

## Findings

| Check | Exit | Observation |
| --- | ---: | --- |
| wiki:health --json | 1 | 439 maintained pages; 147/147 canonical reachable; 4,761 link occurrences; 1,635 anchored occurrences; 3,847 distinct edges; 42 broken paths, 2 broken anchors, 49 hard errors total. |
| wiki:content-health --json | 0 | 15 warnings: 6 missing path, 3 stale-unimplemented-script, 2 unratified-canonical, 2 duplicate-paragraph, 2 large-section. Zero exit does not mean zero warnings. |
| wiki:graph | 1 | Generated graph DOT, 1,134 nodes / 3,847 edges. CLI exits on same hard-error count (wiki-health.mjs); not a second independent integrity failure. |
| scripts/check_docs.py | 1 | 573 files, 46 problems. |
| repo:docs-health --json | 1 | 488 packets; one reported missing Current checkpoint; 362 Done ledger omissions (historical advisory, do not fabricate retrospective ledgers). Two current regression strings below. |
| wiki:bench:static --json | 2 | Gold validation failed before any metrics; retrieval performance NOT MEASURED. |
| Three E2 wiki:find queries | 0 each | All ran clean; top results still misdirect. |

Reachability: one weak component, median 2 hops, P95 2, max 3, zero orphan warnings, three dead-end warnings. No authority-route/unreachable-canonical errors. Do not infer semantic correctness from reachability.

## E2 retained limitations and benchmark repair

Exact [E2 owner acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/8b764f08bff772619d95fdb42bd14f96b3e13b36/work/designs/archive/gameplay-knowledge-refoundation/OWNER-ACCEPTANCE.md) at accepted SHA `a6514c71a10b8521ab3db4f42eb3f8e7d8d56360`: automated search ranks a nearby page ahead of governing headings for item ownership, consequence admission and actual implementation. Source-level PASS, not runtime certification.

| Query | First normative result | Disposition |
| --- | --- | --- |
| Who owns an item? | `docs/product/experience/README.md#who-owns-each-reader-promise` | Wrong primary topic. |
| Who admits a consequence? | `docs/technical/engine/mechanics-and-capabilities.md#consequence-narration` | Nearby narration, not exact admission owner. |
| What is actually implemented? | `docs/technical/engine/concurrency-and-recovery.md#what-c1-and-c2-actually-proved` | Narrow historical proof rather than general maturity; STATUS companion present but low-score long Orientation. |

All first normative scores are 9; no claim of improved ranking. Verify precise governing sections before assigning gold owners. For general implementation questions distinguish status companion from normative authority; do not classify STATUS as product policy.

The runner `scripts/repo-tools/wiki-bench-static.mjs` validates `scripts/repo-tools/wiki-benchmarks/static-v1.mjs` before running metrics. Eight invalid references across six cases:

- P07: two missing Storyteller headings; preserve invent/refuse distinction.
- D01: missing bounded-routine proposal; preserve standing-life deferred status.
- D02 and A02: missing consented-default proposal; preserve absence/default authority and negative.
- A05: missing experience principles file; preserve prohibition on historical essay authority.
- A06: old Change catalog and AGENTS headings; preserve refusal to rerun Done without new selection.

Migrate expected owner references by actual semantic ownership, retaining case IDs, questions, required/companion distinctions, negatives and old version provenance. Do not delete difficult cases, weaken lane constraints, or tune against answers. Validate and rerun benchmark and self-tests; report dataset revision and noncomparability where gold changed. Only then consider a narrow generic ranking/classification repair using counterexamples and independent paraphrases; no new search architecture. Direct owner reading remains a separate acceptance gate.

## Bounded realization allocation (proposed, not packets)

A: root README, docs entrance, Atlas chapters per ASSESSMENT, ENGINEERING source route. The strict check reports 3 docs entrance, 3 Atlas, 1 ENGINEERING errors. Protect unchanged product and technical meaning.

B: STATUS (9 strict errors and 2 large-section warnings), ROADMAP (3 strict errors), runbooks (12 strict errors), packages/db and tools/db-operations maps (4 strict errors), Core/Temporal source maps, infra/evidence/research entrances. Exact commands, source anchors, permission boundaries and scoped evidence require source trace before edit. Preserve failure records and owner limits.

C: benchmark recovery and final integrated integrity/retrieval reconciliation; narrowly repair remaining active canonical routes (one strict technical link and measured warnings). Current two docs-health regression strings are inference-foundation INVESTIGATION self-link and repository-agent-workbench source audit old application README. The seven strict work-tree findings and three harness links (two .agents, one .cursor) require owner coordination, not wholesale rewrite or unauthorized packet/adapter mutation. Reconcile applicable route-only edits with affected owners; otherwise assign precise findings to owners and triggers. Historical ledger omissions are not a mandate to rewrite 362 archive packets. No blanket scanner exemptions.

Strict check has 46 reported occurrences, not 46 independent defects. Full path/heading and typed-edge identities must come from source and parser outputs at realization baseline. The first capture contains graph summary, not graph JSON or issues JSON; retrieve generated artifacts for complete comparison at planning/qualification. No claim that all 49 hard errors have been individually classified. Preserve unchanged current instructions and all First Playable work.

**Decision gate:** owner ratified D1–D4 and the three-outcome realization strategy on 2026-11-29; see [current Design](README.md) and [realization register](../../../changes/open/whole-wiki-integration/README.md). This historical diagnostic receipt is not a fresh proof or implementation commission.
