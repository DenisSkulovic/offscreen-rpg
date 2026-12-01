# PX-E1-07 | Historical reader and exact checkpoint/fork lifetime

**Status:** IMPLEMENTED — source gate PASS: custody `d0f23648b`, fork fence `904475dcb`, explicit handoff + tests `b86cfcffc`; vitest history 12, fork 7, features/play 145/145. Browser and joint proof remain with PX-E1-10; ancestor/descendant, hash-invalid, owner-switch and A-B-A-within-one-Check guards exist in source but are untested. **Prior standing:** READY (dependency-gated) per independent [readiness pass 02](../../../../open/player-experience-renewal/readiness/pass-02.md) at `0642e4c594fa60837a090f70c0416e91551996b2`; separate explicit commission pending. Base `008f39122f0be8e8f1452cb9727ab26e1698cfd6`; ratified `202af89fe0efb0678ec48c106405ab8e10bf4ae1`. [Group and dependency graph](../../../../open/player-experience-renewal/README.md). [Task cards](../../../../open/player-experience-renewal/2026-11-30--px-e1-07-journal/TASKS.md), [source map](../../../../open/player-experience-renewal/2026-11-30--px-e1-07-journal/SOURCE-MAP.md), [proof](../../../../open/player-experience-renewal/2026-11-30--px-e1-07-journal/PROOF.md). PHYSICAL §3.4 selected; canonical product/client owners promoted. Predecessors: PX-E1-02. 3 ordered checkpoints; no parallel writers within this Change.

**Outcome:** Journal gates authorized chronology and exact checkpoint separately; explicit renewed fork handoff, standalone Chamber parity.

**Dispatch after readiness and commission only:** coordinator checks actual repo/HEAD, accepted predecessor joins and affected-source drift; one bounded task at a time, read only its card plus exact source anchors and named shared contract section. Existing Git lifecycle and proof rules apply. New paths are expressly identified by cards; no other writes, dependencies, endpoints, migrations, production deploy, provider calls, native activation or unrelated fixes. Implementation branch integration only; no independent main cutover. Stop affected scope on material contradiction or failed safety proof. No source or proof ran at planning.

| Task | Result | After |
| --- | --- | --- |
| T01 | Separate history mode, query eligibility and selection | none |
| T02 | Fence fork and preserve standalone handoff | T01 |
| T03 | Exercise real history and fork Query lifetimes | T02 |

**Acceptance:** P3/P4: history/selected checkpoint exact identity and independent authority; preserve source prose and legacy Chamber.
