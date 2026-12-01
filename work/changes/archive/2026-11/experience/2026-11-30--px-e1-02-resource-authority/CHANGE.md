# PX-E1-02 | Exact resource refusal and committed GET recovery

**Status:** IMPLEMENTED — source gate PASS: T01 `179a70809`, T02 `0f102b2f5`, T03 `ceb3eb2b9`, T04 `020f211f8`; vitest authority/write/snapshot-query/history-query 47/47 on actual Query observers. Browser/built proof and consumers (06/07/09) remain. **Prior standing:** READY per independent [readiness pass 02](../../../../open/player-experience-renewal/readiness/pass-02.md) at `0642e4c594fa60837a090f70c0416e91551996b2`; separate explicit commission pending. Base `008f39122f0be8e8f1452cb9727ab26e1698cfd6`; ratified `202af89fe0efb0678ec48c106405ab8e10bf4ae1`. [Group and dependency graph](../../../../open/player-experience-renewal/README.md). [Task cards](../../../../open/player-experience-renewal/2026-11-30--px-e1-02-resource-authority/TASKS.md), [source map](../../../../open/player-experience-renewal/2026-11-30--px-e1-02-resource-authority/SOURCE-MAP.md), [proof](../../../../open/player-experience-renewal/2026-11-30--px-e1-02-resource-authority/PROOF.md). PHYSICAL §3.1 + 3.4 selected; canonical product/client owners promoted. Predecessors: none. 4 ordered checkpoints; no parallel writers within this Change.

**Outcome:** Per-owner query custody and exact GET boundaries, with actual locked Query discriminators; not a standalone production cutover.

**Dispatch after readiness and commission only:** coordinator checks actual repo/HEAD, accepted predecessor joins and affected-source drift; one bounded task at a time, read only its card plus exact source anchors and named shared contract section. Existing Git lifecycle and proof rules apply. New paths are expressly identified by cards; no other writes, dependencies, endpoints, migrations, production deploy, provider calls, native activation or unrelated fixes. Implementation branch integration only; no independent main cutover. Stop affected scope on material contradiction or failed safety proof. No source or proof ran at planning.

| Task | Result | After |
| --- | --- | --- |
| T01 | Single counter and exact refusal ledger | none |
| T02 | Guard actual snapshot GET and Query return | T01 |
| T03 | Guard exact chronology and checkpoint GETs | T02 |
| T04 | Prove explicit committed observer recovery | T03 |

**Acceptance:** P3/P4: mandatory locked TanStack Query execution; gate stays closed until current exact committed GET; 06/07/09 own actual consumer gates. No production join independently.
