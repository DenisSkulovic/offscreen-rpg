# Domain capabilities | initiative

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**Outcome:** the game domain and the reusable application capabilities the writer needs: document collections, workspace, retrieval, collaborative access, storyteller profiles, campaign (Stories and Story Play) and the foundation integration that connects them.

**Baseline:** the E2 architecture was approved by the owner on 2026-12-05 at bounded scope ([E2 baseline candidate](E2-BASELINE-CANDIDATE.md) §10–11). The decision history is in [technology consolidation](TECHNOLOGY-CONSOLIDATION.md). Approval is not evidence of implementation, native verification or permission for paid execution.

## Design proposals

| Proposal                                                             | Scope                                                                                                                  |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [DOM-D01](game-domain-decomposition/PROPOSAL.md)                     | Game domain decomposition; owns the Story Play reconstruction [epic](game-domain-decomposition/implementation/EPIC.md) |
| [CAM-D01](campaign/PROPOSAL.md)                                      | Campaign: Stories and Story Play                                                                                       |
| [STO-D01](storyteller/PROPOSAL.md)                                   | Storyteller profiles                                                                                                   |
| [LIB-D01](document-collections/PROPOSAL.md)                          | Document collections                                                                                                   |
| [WSP-D01](workspace/PROPOSAL.md)                                     | Generic workspace                                                                                                      |
| [Document workbench](document-workbench/PROPOSAL.md)                 | Workbench operations, consolidated with WSP-D01                                                                        |
| [RET-D01](retrieval/PROPOSAL.md)                                     | Knowledge retrieval                                                                                                    |
| [AUTHZ-D02](collaborative-access/PROPOSAL.md)                        | Collaborative access                                                                                                   |
| [FND-D01](foundation-integration/PROPOSAL.md)                        | Consumer-driven foundation integration                                                                                 |
| [Agent delegation](../../../../backlog/agent-delegation/PROPOSAL.md) | Bounded agent delegation                                                                                               |

## Epic and shared material

- [Writer epic](implementation/EPIC.md): the provider-free E2 writer, steps 1–4.
- [Walkthroughs](walkthroughs/README.md): shared end-to-end examples used by every proposal here.
- [Recovered findings](recovered-findings.md): inputs from a rejected session, kept for the designers to evaluate.

Each designer edits only their own proposal. Cross-proposal decisions go to the owner.
