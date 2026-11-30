# NEXT-E1-19 | source and delta

Inspected source baseline `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; selected realization details in [group interfaces](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md) and [actual routes/consumers](../../../../../designs/archive/nextjs-foundation/implementation-record/SOURCE-MAP.md). No new files below are claimed present.

`infra/environments/release/install.sh` currently applies edge YAML and route together; rollout.mjs buildFilteredApplyManifest/prepareReleaseApplyManifest/verifySelectedReleaseRollouts and selected-family receipt annotation. [G](../../../../../designs/archive/nextjs-foundation/implementation-record/INTERFACES.md#g-deployment-transition-realization). Preserve other selected families and migrations.

At `f8e0dcd2bc8ecf6659265144aeaa9f43fef45638`, `buildFilteredApplyManifest` emits all selected Services and receipt-annotated Deployments, not only changed digest. `install.sh` 294ff joint edge apply; chart web Service/replicas mutable. G1 partitions exact family ownership, captures warm Service/template/replicas, and restores all three under UID/version tests. 20 reuses exact native engine.
