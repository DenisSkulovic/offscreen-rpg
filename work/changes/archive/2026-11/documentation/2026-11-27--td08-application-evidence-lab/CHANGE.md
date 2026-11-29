# TD08 | Application evidence and experimentation

**State:** Done — source joined to implementation/technical-documentation-renewal; joint semantic acceptance pending (PD07/TD10 and Design). **Kind:** DOC. **Base:** `4b621ec9708361a2304efdcff4d34bb7da2b6c88` main; E1 DEFENDED at `c7058958ec3f43fd37ec680d05757561d628926b`, owner accepted 2026-11-27. **Target:** `implementation/technical-documentation-renewal`. [Accepted Design](../../../../designs/archive/technical-documentation-renewal/README.md) · [Group](https://github.com/DenisSkulovic/offscreen-rpg/blob/bb91d0a9da25d374ce565582639ddc91101281b3/work/designs/archive/technical-documentation-renewal/implementation-record/README.md).

**Release:** [group readiness and dispatch](https://github.com/DenisSkulovic/offscreen-rpg/blob/bb91d0a9da25d374ce565582639ddc91101281b3/work/designs/archive/technical-documentation-renewal/implementation-record/README.md#owner-release-and-independent-readiness); exact reviewed candidate `606de3a0a4856eb36ce275bd4bc109ea46d480c0`. Verify named assignment, actual target, branch guard, prerequisites and custody before editing.

## Implementation first-screen brief

Five application observability pages and two laboratory pages; native OBS is a protected no-op. 4 bounded editorial tasks. Parent reads [TASKS](TASKS.md) and [PROOF](PROOF.md); child receives one card and named anchors. [SOURCE-MAP](SOURCE-MAP.md) is planner evidence. No source predecessor; group frozen transfer facts are available at planning base. Verify active ownership and actual HEAD before dispatch. Downstream: TD10. No paid, cluster, DB, provider, runtime, fixture or configuration operations.

## Target and exact write set

- `docs/technical/observability/identities-and-evidence.md`
- `docs/technical/observability/capture-and-provenance.md`
- `docs/technical/observability/investigation-and-reconstruction.md`
- `docs/technical/observability/retention-and-access.md`
- `docs/technical/observability/telemetry-and-diagnostics.md`
- `docs/technical/lab/chamber-and-fixtures.md`
- `docs/technical/lab/experiment-protocol.md`

Retain existing path and headings; substantive authority-first rewriting, not label-only. Preserve selected/proposed distinctions, conditions, negative guarantees, unique realization facts and exact proof provenance. No new product/architecture decisions. Only these paths and own closure records may change. Protected AC/OBS/native normative owners excluded. Any active overlap gates only the affected task.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Selected change / no-op | Related owner | Proof |
| --- | --- | --- | --- |
| Technical | Listed owners: editorial restructure only, no new semantic authority | exact task anchors and transfer table | meaning-preserving diff and negatives |
| Product | Unchanged authority; no new commitments | listed read-only canonical anchors | preserve selected constraints |
| Code | Unchanged because DOC only; no executable source/config/test edit | inspected source anchors | actual diff |
| Related | Shared maps/indexes/STATUS reserved to integration; report concrete affected routes | TD10 | navigation and preservation proof |

## Closure

Once separately Ready and commissioned, branch from verified `implementation/technical-documentation-renewal` using `change/td08-application-evidence-lab`. Run `node scripts/repo-tools/change-branch-guard.mjs --change TD08 --target implementation/technical-documentation-renewal --design technical-documentation-renewal` before edits; recheck branch, dirty state, ownership and prerequisites. Parent owns staging, lock, reconciliation, gate and archive. [PROOF](PROOF.md) before join. Archive own packet on implementation target before reporting completion; verify archive present/open absent, report exact SHA. No automatic successor, no independent main merge, no runtime acceptance claim.

## Reconciliation ledger (complete before Done)

| Affected heading | Authority | Target delta / unchanged reason | Source delta and SHA | Evidence tier | Negative proof | Route update |
| --- | --- | --- | --- | --- | --- | --- |
| Observability owner map and 5 pages | Authority-first openings, current-realization separated from selected/proposed, folded essay invariants moved into governing sections | Editorial; stale routes corrected | Page commit cc42f3484d926ae1562d5a6ffa88e9a7126e3b8e | source-inspected | Telemetry cannot reconstruct a missing commit; interrupt has no success receipt; proposal is not a writer; metadata read grants no prompt; native charts do not mean game spans | TD10 |
| Lab 2 pages | Current createChamber/LabRun/api-lab routes vs C01-C16 target; proof tiers single-sourced | Editorial | same | source-inspected | Fixture success is not provider quality; unknown target refused; report grants no production permission | TD10 |

## Closure receipt

- Page commit `cc42f3484d926ae1562d5a6ffa88e9a7126e3b8e`; paths: the seven owned pages only.
- Checks: `git diff --check` PASS; `check_docs.py` 96 problems = baseline (no new); `docs-health.mjs` = baseline. Link health is not semantic proof. Runtime, provider, cluster proof NOT RUN.
- Transfer fact PD06 ai-engineering Status landed at `investigation-and-reconstruction.md` Owner map ("Product status received from the AI engineering workspace"), provenance product page Status 2026-11-14.
- Semantic answers: capture negatives in Owner map and capture sec 1/3 (receiptId null on interrupt); `ai.operation.read` is redacted diagnostics only (page opening, acceptance negative 1); current world never fills history (Reconstruction steps); retention figures stay candidates (opening, sec 6); native charts do not mean game spans (telemetry opening, sec 2); no raw SQL/prompt in logs (sec 6); missing trace does not erase history (sec 3); fixture is not provider proof (chamber Proof tiers); unknown target refused (chamber sec 9, protocol sec 8); report grants no production permission (protocol Proof tiers).
- Heading mapping: all existing headings retained; Chamber "Story response capability boundary" body moved into sec 9, heading kept as a pointer for inbound archive anchors.
- Deferred Medium/Low: stale `packages/application` references in other pages and Chamber section 10/protocol module sketches beyond named files are target, not verified; destination group register (custodian).

## Reconstruction pass (R2) — source-claim correction

Independent audit of the joined first pass (otherwise SUBSTANTIVE) found two source claims contradicted by code. Page commit `c654895e0`: investigation-and-reconstruction "Current realization" now states the registry holds `forensics.campaign.situation.read` and none of the proposed `forensics.*` taxonomy names; telemetry-and-diagnostics names the actual `writeRuntimeLog` callers (API and worker entrypoints) and says `apps/game-authority` imports only `classifyRuntimeError`. Checks: `git diff --check` clean; check_docs unchanged. Deferred Low: chamber "old convergence notes dated" only partly done (2026-11-12 audit labelled dated).
