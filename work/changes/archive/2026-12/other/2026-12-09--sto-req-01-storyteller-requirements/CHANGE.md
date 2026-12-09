# STO-REQ-01 | Storyteller requirements consolidation

**State:** Done (2026-12-09). [Review 01](review-pass-01.md) of `fe75a615b` returned REVISE (H01–H03 blocking); [focused confirmation 02](review-pass-02.md) of `a18ef4217` returned ACCEPT WITH MINOR CORRECTIONS, applied before closure.
**Kind:** documentation.
**Approval and owner:** owner-authorized fast renewal pass (2026-12-09); ChatGPT holds requirements, design, planning and independent review authority. This Change promotes already ratified intent; it ratifies no new guarantee, policy or mechanism.
**Integration:** `main`, standalone squash from `19de59dea`. Branch `change/sto-req-01-storyteller-requirements`. **Landed SHA:** `03ff41a372b7fbb06e31d273e1cf38ac4ec29d2e`.

## Outcome

A reader finds Storyteller profile requirements in their permanent homes instead of reconstructing them from E1/E2 design dossiers:

- the player-facing profile lifecycle in [reusable profiles](../../../../../../docs/product/storyteller/profiles-and-settings.md#reusable-profiles);
- the package requirement set, selected policy values, consumers and known gaps in the [Storyteller package README](../../../../../../packages/domain/storyteller/README.md#requirements);
- a current standing in the [STO-D01 dossier](../../../../../designs/open/storyteller/README.md);
- the Storyteller row of [STATUS](../../../../../../STATUS.md).

Meaning that must stay intact: the eight creative controls, their precedence and the captured-settings semantics; copy-first reuse; full named history versus public head-only; frozen continued story use; Stories, Story Play, Agents, Models and Usage ownership.

## Authority

- **Product:** E1-PROFILES-CANDIDATE §1, §4–§6 as carried by the owner-ratified [E2](../../../../../designs/open/storyteller/E2-CONSOLIDATED.md) ([ratification §10–11](../../../../../designs/committee/domain-wave-v/E2-RATIFICATION-CANDIDATE.md#11-ratification-owner-decision-2026-12-05-reviewed-candidate-3904ba3c1)); [CONVERGENCE §5](../../../../../designs/committee/first-playable/CONVERGENCE.md#5-creative-settings) (the `WriterFacingSettingsV1` contract, now owned by the package README); [SCP E2 §3](../../../../../designs/open/starter-content/E2-CANDIDATE.md).
- **Technical:** [selected resource authorization](../../../../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1) already owns named roles, live public read, copy-first and frozen selection; unchanged and linked.
- **Source:** `packages/domain/storyteller` and `tools/storyteller-publish` at `19de59dea`, inspected for realization and gaps only.

## Planned impact | planned-impact.v1

| Plane     | Selected authority and exact change/no-op                                                                                                                                                                                    | Related documents/maps to inspect                                                          | Evidence/decision                                              |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| Product   | changed: `docs/product/storyteller/profiles-and-settings.md#reusable-profiles` (new section), `#current-implementation-boundary` (one dated bullet), Owns line                                                               | `docs/product/storyteller/README.md`, `docs/product/README.md` route to the page unchanged | promotion of E1 §1/§4/§6 as ratified by E2; independent review |
| Technical | unchanged because `security-and-trust-boundaries.md` AUTHZ lines already state the cross-package rules; the package links them rather than copying                                                                           | `docs/technical/platform/agent-core.md` skills line                                        | source inspection                                              |
| Code      | unchanged because no executable modification is authorized; negative: no source, test, schema, migration or content file in the diff                                                                                         | package source map in its README                                                           | `git diff --stat`                                              |
| Related   | changed: `packages/domain/storyteller/README.md#requirements` (requirement set, creative defaults schema, consumers, known gaps); `work/designs/open/storyteller/README.md` standing and Target; `STATUS.md` Storyteller row | `E1-PROFILES-CANDIDATE.md`, `E2-CONSOLIDATED.md` left as design history                    | link check                                                     |

## Claim map

| Before                                                                                | After                                                                                                                      |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Profile lifecycle intent existed only in a design candidate                           | Product page states it; package README states the package requirements                                                     |
| Package README deferred all intent to E1/E2                                           | Package README holds the requirement set and links the design for history                                                  |
| Dossier standing: "not E1 ratification … no source authorized"; Text Versioning reuse | E2 ratified at bounded scope, SQ conditional; source built at source scope; Text Versioning not revived; open items listed |
| `WriterFacingSettingsV1` stated only in CONVERGENCE §5                                | Package README owns the persisted schema; Stories keeps permissions, resolution and capture                                |
| STATUS: legacy `packages/storyteller` POC                                             | `packages/domain/storyteller` source-built, not qualified; legacy retired; writer and memory still unproved                |

**Falsifying counterexample:** a reader who concludes from the new text that public visibility, archived-profile discovery, history paging, portraits or management routes are built, or that profile edits or archive change a story's pinned revision, shows the Change failed.

## Proof

- `pnpm docs:check`; semantic before/after review against E1 §1/§4–§6 and E2 §10–11; independent review by ChatGPT.
- Code: NOT RUN (no executable change).

## Handoff

Closed. Implementation gaps stay in the package README [known gaps](../../../../../../packages/domain/storyteller/README.md#known-gaps). Cross-package deltas and owner questions are reported to ChatGPT, not edited here.

**For the Agents owner** (`docs/technical/platform/agent-core.md`, currently edited on `change/agents-requirements-consolidation`). The stale sentence in the amended skills bullet:

> Qualification STO-E2-Q1 and FND-E2-Q2 are NOT RUN.

Proposed replacement:

> Native STO-E2-Q1 cases passed at WVW-03 source scope (12/12 with STO-E2-Q2, joined `abe70cee8`); that is historical source-scope evidence, not current-source qualification or joint acceptance, which remain NOT RUN with FND-E2-Q2.
