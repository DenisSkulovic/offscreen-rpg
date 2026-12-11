---
name: documentation-reconciliation
description: 'Use when product or technical documentation is stale, contradictory or bloated after a change or audit, to restore one current owner per fact. Not for writing a unit''s requirement set (component-requirements).'
---

# Documentation reconciliation

Use when a source inspection or completed feature reveals documentation drift, when navigation is confusing, or when text has become expensive to maintain. Assess against the navigation and retrieval rules in [documentation](../../rules/documentation.md), not only today's repository shape, and follow its map and evidence conventions, especially [documentation is the product bible](../../rules/documentation.md#documentation-is-the-product-bible).

**Hierarchy:** product documentation is the ultimate product truth; technical documentation is the second layer; code is an artifact. The binding order is the [requirements law](../../../AGENTS.md#requirements-are-the-authority-code-is-an-artifact). Reconciling “code moved, docs silent” is **mandatory repair**, not optional cleanup. Reconciling by rewriting the bible to match bad code is forbidden—escalate.

**Two moments.** When required behavior changes, the approved baseline is written into the maintained specifications before implementation. This procedure does not authorize specifying that behavior afterward. At closure, and when inspection finds drift, reconcile realization, evidence, maps and dependents, and repair a stale normative requirement as a failure.

**Required at issue closure:** for every material documentation or implementation issue reaching Done, this procedure is **mandatory** for each affected claim whose baselined target changed, and for any specification-versus-code drift found. Scope is limited to the specifications and navigation maps the issue affects, not a repository-wide rewrite. The issue record's specification impact table and closure reconciliation are owned by [documentation issues](../../rules/documentation.md#documentation-issues). The ledger is required even when every target is `unchanged`, with the reason. A tooling change that leaves the specified behavior alone records `no product/technical behavior impacted` instead of editing product pages. `not run` cannot be marked Done. **An issue is not Done while affected maintained specifications would remain materially stale.** The ledger is a checklist of affected assertions; it does not prove them true. The specification impact table is the plan written before Ready, not this ledger and not proof that the plan happened: closure compares that table, the diff and known contract dependents. A known dependent omitted from the ledger stops Done; a see-also link does not. An empty result means no known route.

1. State **which claim or route is wrong**, where its authority should live, and whether the mismatch is spec-vs-code or docs-vs-docs. Do not assume code wins over intended product behavior.
2. Find the owning product/technical document. Preserve consequential decisions, invariants, examples and unresolved questions. Remove duplicate explanations, dated implementation diaries and repeated speculation; keep links/short summaries where they serve different readers.
3. Keep _desired_, _implemented_, _fixture-exercised_, _live-observed_ and _human-accepted_ distinctions explicit. Do not turn an unverified claim into a fact while compacting.
4. Update incoming links and the relevant navigation map, including [system requirements](../../../docs/system/README.md) or [docs map](../../../docs/README.md) when affected. For a long technical page, prefer a small in-page question-to-heading route rather than duplicating its content. For changed headings/paths, use a focused link check where useful. Don't rewrite unrelated documentation merely to make prose uniform.
5. Return a small ledger: authoritative owner, redirects/links repaired, contradictions removed, claims still needing verification and next evidence step.

## Structural migration

When retiring work artifacts, reconcile still-relevant findings, known limitations, low-resolution areas, deferred decisions and residual assurance in the affected durable technical owner or code-adjacent README, following [durable engineering knowledge](../../../REPOSITORY-STRUCTURE.md#durable-engineering-knowledge). Preserve their status, provenance and triggers; never promote a hypothesis or unrun proof as an accepted or realized guarantee.

When a documentation issue creates, splits, merges, moves or retires a maintained document, list each file operation in the issue record ([documentation issues](../../rules/documentation.md#documentation-issues)) and, once the diff exists, record in its verification record where each unique claim went. A split or merge is not reconciled while a unique claim or negative constraint is missing from the successor, or while an inbound anchor still points at a heading that moved. Retiring a proposed page does not approve its text. A reviewed page left untouched is `NO-OP` and stays out of the diff. Checked links do not prove the meaning survived.

Prefer clear ownership, bounded reading and preserved semantics. [Issue record files and scale](../../references/planning.md#issue-record-files-and-scale) governs issue record size; a permanent contract may remain long when coherent and selectively readable.
