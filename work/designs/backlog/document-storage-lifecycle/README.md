# FPC-D01 E2 | Physical Storage Lifecycle

**Standing:** deferred Design candidate, not selected, ratified or commissioned. **Owner:** repository owner with D01/D02/D04 and platform owners as applicable. **Origin:** owner-directed FPC-D01 scale horizon and [committee pass 01](https://github.com/DenisSkulovic/offscreen-rpg/blob/6f0bca8dc70c32e8d223758c53a680573491463f/work/designs/open/document-versioning-foundation/committee/pass-01.md) on `47fed995d1675d039b637aa99e9c4f26d63b614c`, 2026-11-29. [Programme map](../../../../work/undertakings/open/first-playable-campaign/UNDERTAKING.md#candidate-design-horizon) · [E1 contract](../../../../packages/foundation/document-versioning/CONTRACT.md).

**Question:** How can independently addressable immutable logical revisions safely migrate into packed physical storage and be retained or erased without invalidating exact citations or exposing private anchor bytes?

**Candidate outcome, not selected architecture:** Investigate verified immutable pack/index/location authority, bounded migration and rollback, mixed readers/writers, exact physical dependency inventory, corruption containment, retention including staged and in-flight roots, export/read leases and backup/restore. Coordinate D02 stable authorized namespace and reachability; coordinate player data lifecycle for real erasure. Determine whether packing and retention should split into separate evolutions. No automatic compaction, global dedup or migration from E1.

**Reason deferred:** E1 provides representation-independent identity and bounded efficient reconstruction for first playable. These decisions need actual workload/lifecycle evidence and are not required for bounded offline E1 construction. No claim E1 meets the million-user scenario.

**Activation trigger:** Before real retained-user data/deletion or demonstrable object-count/metadata pressure, and before large external scale. D01 E1 selected identity contract and representative storage evidence; actual owner selects and refreshes.

**Proof intent, not selected test contract:** Exact logical references survive copy/verify/atomic location cutover, concurrent reads/writes, restart and rollback; deletion cannot remove a needed physical anchor or retain forbidden private bytes contrary to selected policy. Capacity and recovery measured on real selected storage.

No implementation, live operation, provider spend or automatic commission. Preserve [E1 deferred obligations](../../../../packages/foundation/document-versioning/README.md#durable-deferred-obligations-committee-pass-01); select and inspect actual source before activation.
