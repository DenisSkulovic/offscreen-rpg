# NEXT-E1-19 | source and delta

Inspected source baseline `62d3aeef4a0d978ec69a99bde7f927c2669bd1a3`; selected realization details in [group interfaces](../INTERFACES.md) and [actual routes/consumers](../SOURCE-MAP.md). No new files below are claimed present.

`infra/environments/release/install.sh` currently applies edge YAML and route together; rollout.mjs buildFilteredApplyManifest/prepareReleaseApplyManifest/verifySelectedReleaseRollouts and digest-only comparison. [G](../INTERFACES.md#g-deployment-transition-realization). Preserve other selected families and migrations.
