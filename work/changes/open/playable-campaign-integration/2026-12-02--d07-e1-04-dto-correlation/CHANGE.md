# D07-E1-04 | route-bound DTO and receipt correlation

**PROPOSED; focused independent readiness and explicit commission pending.** Repository `DenisSkulovic/offscreen-rpg`; selected architecture `c99b1b9de7904223deac1933db0b3df909f80112`; inspected implementation target `implementation/playable-campaign-integration` at `3bde9c45188f06a5c2b545a94b8e8000c459df02`; Change branch `change/d07-e1-04-dto-correlation`. [Register](../README.md) · [source map and exact implementation](SOURCE-MAP.md) · [task](TASKS.md) · [proof](PROOF.md). D07 01, 02, 03 DONE on target; 02 transferred the five canonical D04 public codec blobs and repeated affected portable proof. No further D04 server, native or D08 host prerequisite to this pure slice. Full D04 P01 and real M1 stay required downstream.

Outcome: shared browser/Node DTO-to-route and status correlation for the existing seven routes. Actual public D04 codecs own shapes, limits, canonical requests and receipt semantics; the new leaf owns the selected wire mapping, no alternate validation of domain fields. Server and client consume the same mapping. No route registration, authorization, host policy, response writing or side effect. One bounded task, exact three source/test paths. No new dependency or lockfile.

| Plane | Planned delta | Assigned proof |
| --- | --- | --- |
| Product | No exposed behavior; enable downstream real command/read adapters | No host registration/profile activation |
| Technical | Exact command key/campaign binding, typed success status and receipt/read correlation, strict domain refusal envelope | Literal normal/crossed/negative vectors; actual D04 parsers |
| Code | Add `packages/story-interface/src/narrative-dto.ts`, `packages/story-interface/test/narrative-dto.test.ts`; add one `./narrative-dto` export to existing `packages/story-interface/package.json` | Filtered build, focused compiled tests, differential graph |

Do not rewrite D04 codecs, 01 framing, 02 routes or 03 reader. Do not silently interpret a host failure as domain refusal or an HTTP timeout as non-admission. Server may map only actual typed domain results; actual raw framing/headers/owner/auth/serialization/deadline/settlement are separate host/client owners. Prior and cross-observation state remains with the client authority and existing D04 compareReceipt, never this pure leaf. Join after assigned proof including bounded inherited graph disposition; archive/publish/retire. No successor dispatch, main merge, live resources or spend.
