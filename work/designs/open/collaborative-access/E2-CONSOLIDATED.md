# AUTHZ-D02 E2 | Consolidated candidate: enforcement points under the selected technology

**Standing:** central design custody under the owner's technology-consolidation commission (2026-12-05).

- **Baseline:** `main` `5917cddfd`. The central map is [TECHNOLOGY-CONSOLIDATION](../../committee/domain-wave-v/TECHNOLOGY-CONSOLIDATION.md).
- **Owner product clarification (2026-12-05, creative corpus):** **policy D amended for committed supporting documents only** (V1 selected; §2a). Policy D still applies unchanged to working changes, scratch, unresolved or rejected proposals, model internals and receipts.
- **Unchanged:** the **owner-selected policies A–C, E, F** and D outside that scope ([E1-SELECTED-POLICY](E1-SELECTED-POLICY.md) §1), O1/O3, frozen adoption, copy-first profiles and reversible retirement. The proposed AUTHZ-D01 amendment text (§2 there) is carried, still unapplied.
- **Not done:** no ratification or canonical edit.

## 1. Principle (unchanged)

Each resource owner enforces access. **There is no generic IAM or ACL package.** A mount, id, path or skill reference is never a grant.

## 2. Enforcement points created or changed by the consolidation

| Surface | Rule | Policy |
| --- | --- | --- |
| Mastra `Workspace` construction (Story Play composition) | Every mount is built **after** server-side authorization: exact adoption association, current story/participant/attempt authority, current ordinary rights for ordinary reads. The model cannot name or add a mount. Mastra tools have no authorization concept of their own. | All; D, E |
| LIB edition provider (read-only) | Bound to one authorized `EditionRef`. Never filtered by upstream lifecycle for adopted editions. Public-only scope reads the current head only. | A, frozen adoption, O1 |
| Working-file provider | Scoped to one working set. **Writer-private:** never exposed to human routes, including story owners. Every write transaction runs the consumer `fence(tx)`, so a participant removed by E fences effects. | D, E |
| Provider `grep` and `search_documents` (RET E2) | Scope filter **before** counts, snippets, ranks and line results. The working overlay never reveals a private prior version through a readable successor. | D, A |
| Mastra BM25 in-memory index | **Not adopted.** It would hold cross-scope content in process memory outside the authorization filter, and its index goes stale. | D |
| Tool output | **No host or absolute path disclosure.** Providers omit `resolveAbsolutePath` (observed leak with `LocalFilesystem`). | Privacy |
| Skills (`VersionedSkillSource`) | The exact captured digest is read only. Activation grants nothing. | Wave IV accepted |
| Research child (Delegation E2) | Read-only subset of the parent's already-authorized mounts. No separate child grant. | E (fence), D |
| Git alternative (if ever selected) | Git has no ACL. Grants, visibility and fencing would stay in PostgreSQL unchanged. | — |

## 2a. Policy D amended for the committed creative corpus (owner decision 2026-12-05)

**Previous selection (E1-SELECTED-POLICY §1 D, history preserved):** "Writer-private knowledge stays hidden from ordinary humans, including story owners."

**Amended product meaning (V1 selected; canonical in [library-and-workbench](../../../../docs/product/storyteller/library-and-workbench.md#the-story-collection-is-the-storys-world)):**

- **Explorable:** current story members with story read access may explore the story's **committed supporting documents** and their eligible historical versions, through a secondary read-only story archive.
- **Spoilers:** spoiler-sensitive documents appear after a deliberate story-level reveal. This is a reader-experience preference, **not a security boundary**.
- **Still hidden from ordinary ownership or participation:**
  - provisional working changes and disposable scratch;
  - unresolved or rejected proposals;
  - model internals, execution logs and financial receipts;
  - independently protected upstream reference content.
- **Later audiences:** recipients of shared published fiction (policy C) get **no** archive access automatically. That is a separate future decision.
- **No new machinery:** no ACL package, grant epoch, permission graph, per-document permissions or reveal ledger.

**Prepared technical amendment, for review under the existing lifecycle (not applied).** It targets `docs/technical/platform/security-and-trust-boundaries.md`, under "Selected resource authorization (AUTHZ-D01 E1)". It would be added beside the carried E1 §2 offer:

> - Current story members with story read access may read the story's committed supporting documents and their eligible historical versions at exact publications. Spoiler classification is trusted publication metadata applied as a reader viewing preference, not an authorization boundary. Story ownership or participation never grants access to working changes, scratch, unresolved or rejected proposals, execution internals, financial receipts or independently protected adopted sources; adoption grants nothing on the source. Recipients of shared published fiction receive no archive access by implication.

## 3. Removed proposed machinery

None. AUTHZ already refused an ACL package, grant epochs and rights propagation. Consolidation adds **no** authorization layer.

## 4. Remaining decisions and qualification

| ID | Item |
| --- | --- |
| AUTHZ-E2-D2 | **Resolved 2026-12-05: V1** (§2a). Canonical product amended. The technical amendment above awaits review and ratification. |
| AUTHZ-E2-Q3 | Archive disclosure negatives: a non-member, a removed member and a reader of shared fiction cannot read the archive; no working, scratch, rejected-proposal, receipt or adopted-source content is reachable through archive routes; history respects each version's class. NOT RUN. |
| AUTHZ-E2-D1 | Central amendment of AUTHZ-D01 for frozen adoption (carried from E1 §2; requires review and ratification) |
| AUTHZ-E2-Q1 | Negative tests per provider: an unauthorized mount cannot be constructed; counts and snippets are filtered before disclosure; no absolute path in any tool output; a removed participant's late write is fenced. NOT RUN. |
| AUTHZ-E2-Q2 | E1 §4 race and disclosure obligations (carried) |
