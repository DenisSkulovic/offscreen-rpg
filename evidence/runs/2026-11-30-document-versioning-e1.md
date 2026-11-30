# Document Versioning Foundation E1 | qualification and cleanup | 2026-11-30

**Disposition:** DV-A1–A7 PASS at bounded E1 scope; owner accepted 2026-11-30; exact disposable cleanup PASS. [Canonical contract](../../packages/foundation/document-versioning/CONTRACT.md) · [Owner acceptance](../../work/designs/archive/document-versioning-foundation/OWNER-ACCEPTANCE.md) · [Offline joint receipt](../../work/changes/archive/2026-11/other/2026-11-29--dv-e1-04-source-qualification/CHANGE.md).

Accepted source `c9216b2cd91ca466f033334b61a69f89b960ec99`, branch `implementation/document-versioning-foundation`. The acceptance lead inspected actual source, archived receipts, the native runner and the uploaded sanitized 12-JSON ZIP; did not independently rebuild/rerun the operator's proof. Source tests are recorded in the four archived Changes (13 tasks). Node v24.19.0, pnpm 11.19.0. Object-storage 10/10, documents 17/17, D01 142/142, graph checks 26 PASS and one existing prepared-API-dist skip; no app adoption. Joint offline history economy versus independent compressed full snapshots: small 0.2171, append 0.1194 (both <=0.65), scattered 0.4138, JSON 0.1976, rewrite 1.0; cold sample <=2 GETs; per-instance four-permit admission. Fixture peak RSS ~1.5 GiB is not a service footprint. Existing unrelated docs-health findings recorded in construction receipt, not silently waived as D01 results.

## Native DV-A6 (owner-operated)

| Stage | Observed result |
| --- | --- |
| Transport | Actual SDK 3.922.0, handler 4.14.2; five loopback cases PASS, one HTTP attempt per command; normal/oversized GET, stalled headers/body and lost PUT response; actual settlement, no early abandonment. |
| Prepare | Isolated nonce-bound SeaweedFS 4.54 Deployment, 768 MiB limit, private synthetic bucket, 2 GiB PVC. |
| Race | Independent processes; two controlled winner orders and overlapping dispatch; different genesis HTTP 200/412 with one identity-conflict, identical genesis and child converge, divergent children retained. |
| Read | Thirteen sealed refs, exact logical bytes and physical hash before restart, after restart, after damage. Ten snapshots one GET; three deltas two GETs. |
| Restart | Actual replacement Pod, retained namespace, Deployment, Service, PVC, PV, Secret and image. No reseed. |
| Damage | Separate synthetic anchors removed/corrupted; dependent reads missing/corrupt with two GETs, independent snapshot remains exact; malformed envelope refuses. |
| Outage/retry | Owned forward severed, unavailable without fallback; restore then retry original exact intent, idempotent convergence. Lost-response uncertainty separately established by loopback and injected source fixtures. |
| Closure | 239 native SDK command traces inspected: one attempt and settled send each; every received body terminal. Owner authorization bound prepare/restart/damage. Original journal ended PASS with cleanup not yet requested; later separate cleanup receipt PASS. |

Observed physical objects: two distinct sibling revisions, 33,076 logical bytes each, incremental delta 244 bytes and complete rewrite snapshot 17,913 bytes. This is a comparison of different content, not a same-input compression ratio. Native duration 13m33s includes authorization pauses. No production timing claim.

## Custody and immutable evidence

- Context `kind-offscreen-dev`, cluster UID `d3a42b05-3ef1-4008-a1de-fe689a8aa41a`; disposable namespace UID `8ccee000-49e5-49ee-910a-2206d30d34ac`; PVC `03ac1cd5-a59f-4a0b-9bdb-5822a101209a`, PV `52e7a948-f591-468c-bf10-571a256e7197`; old/new Pod `4aa80ef3-a48b-4a1d-9bf9-1c53e3cb151b` / `105ea21f-9385-4694-b46f-33e701e8fdeb`. Image `docker.io/chrislusf/seaweedfs@sha256:4b42c212543a0acd4c0e675215ecdcaf62a186ef98def76c7e12701871222d15`.
- Original evidence ZIP SHA-256 `6ffca4b85658d664eabb3c37531aeb59ddfc5325d2a4eb736a1d044dc8ef0957` (12 JSON receipts; private operator archive retained outside Git). Sealed fixture SHA-256 `4d7c499ab9478085da4d7899acc6961e2b2112c8e7136b078cc54578360a914d`; compiled runtime fingerprint `5d8b93c96c84703d5ac5f7ccac3e585531c929fcec7f38f230fe0a367cf426fb`. Native harness SHA-256 `6e411ef60f442a7f698d25f54c720b33f1326f9a65c42192b74f6990b4b76027`, loopback harness `6aef67f21ddb123208469f6c401ed448b0531020e1a56e0a30ff2c69868c0be9`, chart `cb1f9c7f2ec8f4bfda18d0b54a6607004557bf47d69c2d458525884151d1d63f`. Preserve original ZIP and runner privately; no credentials, payloads, private file paths or live shared inventory in this Git record.
- Owner explicitly authorized exact disposable deletion after reviewing PASS. Cleanup helper checked original ZIP and identity fence; output `status: PASS`, `namespaceAbsent: true`, `pvAbsent: true`; shared Deployment/Service/PVC identities matched before and after. Separate original cleanup receipt retained with ZIP; original journal is immutable, not rewritten to claim cleanup at earlier time. No other cleanup authorization.

## Limits and successors

Native component proof only: no production HA, power-loss, backup/restore, fleet capacity, tenant deletion, application publication or actual playable campaign. E2 physical lifecycle and E3 scale deferred; D02/D04 own authority, grant/namespace selection, joint native composition and atomic publication. All committee Medium/Low dispositions retained in package owner; no new commission.
