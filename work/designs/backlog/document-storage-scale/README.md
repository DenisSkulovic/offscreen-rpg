# FPC-D01 E3 | Storage at Scale

**Standing:** deferred Design candidate, not selected, ratified or commissioned. **Owner:** repository owner with D01/D02/D04 and platform owners as applicable. **Origin:** owner-directed FPC-D01 scale horizon and [committee pass 01](https://github.com/DenisSkulovic/offscreen-rpg/blob/6f0bca8dc70c32e8d223758c53a680573491463f/work/designs/open/document-versioning-foundation/committee/pass-01.md) on `47fed995d1675d039b637aa99e9c4f26d63b614c`, 2026-11-29. [Programme map](../../../../work/undertakings/open/first-playable-campaign/UNDERTAKING.md#candidate-design-horizon) · [E1 contract](../../../../packages/foundation/document-versioning/CONTRACT.md).

**Question:** What are the total storage and request/CPU/memory costs across real document classes, and which partition, admission and caching mechanisms support the target workload economically?

**Candidate outcome, not selected architecture:** Investigate read/write distributions, document entropy/size and edit locality, object metadata overhead, p95/p99, CPU/heap, quotas, tenant partitions, process/fleet admission, bounded transport settlement, cache/tiered retrieval, workload-aware codec policy, restore and failure behavior. Evaluate compressed snapshots vs delta control and optional dictionary/CDC only if evidence warrants. Coordinate E2 location/packing, D02 authorized scopes and D04 composition.

**Reason deferred:** E1 provides representation-independent identity and bounded efficient reconstruction for first playable. These decisions need actual workload/lifecycle evidence and are not required for bounded offline E1 construction. No claim E1 meets the million-user scenario.

**Activation trigger:** Before large external scale or representative D02 demand / cost regression; selected E1 source/native evidence, safe lifecycle decisions where affected; owner chooses scoped evolution.

**Proof intent, not selected test contract:** Representative reproducible workloads, actual backend counts and rates, cold/warm read and writes, admission and fault tests with tenant isolation, recorded capacity ceiling and cost assumptions. A synthetic extrapolation is not qualification.

No implementation, live operation, provider spend or automatic commission. Preserve [E1 deferred obligations](../../../../packages/foundation/document-versioning/README.md#durable-deferred-obligations-committee-pass-01); select and inspect actual source before activation.
