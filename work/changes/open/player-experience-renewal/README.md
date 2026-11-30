# PX-D01 E1 | proposed construction batch

**Standing:** independent [pass 01](readiness/pass-01.md) PARTIAL READY at `5bafaf4ba7d06cbac192cda4502c3b9c2fff2392` (0 Critical, 8 High, 3 Medium, 1 Low). Corrected candidate pending focused independent pass 02 for 01/02/06/07/09/10, NOT commissioned. 03/05/08 READY and 04 READY (dependency-gated) retained; no dispatch absent commission. Base main `008f39122f0be8e8f1452cb9727ab26e1698cfd6`. Owner-ratified `202af89fe0efb0678ec48c106405ab8e10bf4ae1`; [owner receipt](../../../designs/open/player-experience-renewal/OWNER-RATIFICATION.md), [independent pass 02](../../../designs/open/player-experience-renewal/committee/pass-02.md). 10 Changes, 31 actual ordered checkpoints (including one owner/coordinator-only evidence checkpoint in 10). All P1–P6 NOT RUN. Native C2 outstanding. Independent pass 02 must verify H01–H08 and direct impact only before affected scope can be commissioned. No repeated architecture committee or unaffected card review.

## Dependency and custody

| Change | Outcome | Requires | Checkpoints |
| --- | --- | --- | ---: |
| [PX-E1-01](2026-11-30--px-e1-01-legacy-guard/CHANGE.md) | Scripted opening refusal before admission | none | 3 |
| [PX-E1-02](2026-11-30--px-e1-02-resource-authority/CHANGE.md) | Exact resource refusal and committed GET recovery | none | 4 |
| [PX-E1-03](2026-11-30--px-e1-03-launch-slot/CHANGE.md) | Explicit launch storage slot and compare-reserve | none | 2 |
| [PX-E1-04](2026-11-30--px-e1-04-creation/CHANGE.md) | Launch controller and explicit ready handoff | 01, 03 | 3 |
| [PX-E1-05](2026-11-30--px-e1-05-collection/CHANGE.md) | Home and My Stories collection composition | none | 3 |
| [PX-E1-06](2026-11-30--px-e1-06-command-custody/CHANGE.md) | Play command authority and stable campaign attempt | 02 | 4 |
| [PX-E1-07](2026-11-30--px-e1-07-journal/CHANGE.md) | Historical reader and exact checkpoint/fork lifetime | 02 | 3 |
| [PX-E1-08](2026-11-30--px-e1-08-reader-frame/CHANGE.md) | New player frame and safe paint | none | 3 |
| [PX-E1-09](2026-11-30--px-e1-09-play-composition/CHANGE.md) | Actual story route composition and stable ownership | 02, 06, 07, 08 | 3 |
| [PX-E1-10](2026-11-30--px-e1-10-joint-proof/CHANGE.md) | Joint source and built-browser evidence | 01, 02, 03, 04, 05, 06, 07, 08, 09 | 3 |

Independent source roots 01/02/03/05/08; 04 after 01+03; 06/07 after 02; 09 after 02+06+07+08; 10 after all. Pass-01 ready initial dispatches after explicit commission: 03/T01, 05/T01, 08/T01. 04 remains dependency-gated after corrected/accepted 01 and 03. Corrected 01/02/06/07/09/10 await pass 02. Within 06 T02 now establishes campaign API before T03 settings consumer. Only explicit commission permits dispatch. One isolated Change worktree per branch using existing lifecycle; target implementation/player-experience-renewal. Coordinator serializes joins. Never join 02/06/07/09 as incomplete authority cutover into main. 04 owns launch form/route; 05 owns collection route and canonical creation source-scan; 06 owns hook/offer/settings and ResolutionRecovery controllers; 07 owns history selection custody and UI/fork; 08 owns unchanged frame; 09 owns actual PlayScene, route and all named parent tests including resolution-double-submit. 10 owns new isolated fixture host and actual marked public/browser/server proof; 01 direct seam/source gate is separate. 10/T02 may extend 08 Storybook fixture only after 08 joined, no concurrent writer. Other cross-Change write paths disjoint. No shared speculative cache, no new deps/schema/endpoint/provider. No queue move or activation.

## Shared contracts (read only assigned sections)

- [Exact read authority](READ-AUTHORITY.md) A–D: 02/06/07/09, locked actual Query proof is indispensable.
- [Launch custody](LAUNCH.md) A–B: 03/04, 01 legacy choke. 24k input contract retained.
- [Surface composition](SURFACES.md) A–C: 08/09, scoped 04/05 paint.
- [Joint proof](JOINT-PROOF.md) A–C: 10, owner-operated disposable/browser and assessment. [Planner audit](PLANNER-AUDIT.md).

Normative TARGET/PHYSICAL/DEFENSE remain frozen; no new architecture acceptance by this planning document. FPC-D07 owns renewed full-range launch and guard retirement; D08 owns actual route integration at its accepted isolated boundary, D09/PX-D06 future receipt settlement. Native C2 separate; no bypass of owner fence. Deferred PX-D02–D06, rich appearance/authoring/history etc unchanged. All proof remains unrun. Public marked HTTP, locked Query, actual ready and server fanout proof are mandatory joint/assigned gates, not assumptions. Pass-01 Medium/Low remain deferred per receipt. Current local dirty paths, worktrees, runtime and installed dependency internals unobserved by planner. Do not infer proof from documentation.
