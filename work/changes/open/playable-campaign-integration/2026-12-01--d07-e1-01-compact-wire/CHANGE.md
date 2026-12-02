# D07-E1-01 | shared compact narrative wire framing

**Status: READY — independent [Pass 01](../readiness/pass-01.md) at `32198c130ceb874a348c4a5b621ecd0b79eaf690`; explicit commission pending.** Owner-ratified selected D07/D09 edge `c99b1b9de7904223deac1933db0b3df909f80112` ([decision](../../../../designs/open/playable-campaign-integration/OWNER-ACCEPTANCE.md)); planning baseline `9ad97a9e293f824b45441a02407c6b4ace4d3be0`. Target `implementation/playable-campaign-integration`, Change branch `change/d07-e1-01-compact-wire` only on later explicit commission. [Group register](../README.md) · [source map](SOURCE-MAP.md) · [task cards](TASKS.md) · [proof](PROOF.md). Two serial tasks, one coordinator. Root source outcome independent of D04/D08 host package seam; no source is currently implemented by this packet. No commission, queue change, runtime resources or provider.

Outcome: one small browser/Node portable decoder for the accepted compact frame policy, located in the already shared SQL-free story-interface leaf. Does not expose a route, parse D04 domain DTOs, grant authorization, own command identity or provide native proof. No new workspace, dependency, lockfile, generic parser framework or legacy codec migration. The subsequent closed route table and actual browser/server hosts import the same export; D04 owns the selected pure codec at `@offscreen/story-interface/narrative-campaign` ([group register](../README.md#material-physical-seam-holds)); implementation and proof remain separate. Preserve both export keys when reconciling the shared manifest. No dependency on D04 source for this framing Change.

## Planned impact (planned-impact.v1)

| Plane | Delta | Proof |
| --- | --- | --- |
| Product | No exposed behavior change | No route or mode activation |
| Technical | Realize [selected compact framing](../../../../../docs/technical/platform/http-api-and-client-contracts.md#compact-framing-and-settlement) as one shared pure decoder | Exact source and focused compiled tests |
| Code | Add `packages/story-interface/src/narrative-wire.ts`, `packages/story-interface/test/narrative-wire.test.ts`; modify `packages/story-interface/package.json` one subpath export | Build, exact test file, existing graph gate |
| Exclusions | No other package/importer/lockfile, D04 validators, app, Worker, DB, fixture or infrastructure edits | Diff boundary |

Join after assigned offline checks and source postconditions only. Host receiver/writer, actual Next rewriting, full D04 DTO extrema, native capacity and all M1 proof remain downstream. Stop on material scope or semantic drift or failed required proof. Archive through established Change lifecycle on later commissioned completion; no successor commission.
