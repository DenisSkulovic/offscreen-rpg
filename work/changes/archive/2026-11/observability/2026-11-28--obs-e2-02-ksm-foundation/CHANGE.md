# OBS-E2-02 | Kubernetes inventory and bounded Prometheus identity

**Kind:** implementation. **Standing:** SOURCE ARCHIVED on `change/obs-e2-02-ksm-foundation` at `bba0009b61db`; focused tests PASS (e2-collection 26, render 40). Joint G5, 08 wiring and list/Job/degradation proof remain on the Design and are not passed. Independent [readiness review 01](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c82c257dc98825e320a3acf6f45123fbff162d1/work/designs/archive/observability-infrastructure-visibility/implementation-record/READINESS-REVIEW-01.md) at `9b113bd8e877a6c957750b9ece606223dd15e5a6`. **Baseline:** `main` `1fa759b980d275ef4ad9d11590cf080fc807ccd2`. **Authority:** [defended E2](<../../../../../designs/archive/observability-infrastructure-visibility/README.md>), [pass 02](<../../../../../designs/archive/observability-infrastructure-visibility/committee/pass-02.md>) at `0e731739c8a97e6e83896612acec40f89a26516f`; [selected technical direction](<../../../../../../docs/technical/platform/observability-native-infrastructure.md>). See [group register](https://github.com/DenisSkulovic/offscreen-rpg/blob/9c82c257dc98825e320a3acf6f45123fbff162d1/work/designs/archive/observability-infrastructure-visibility/implementation-record/README.md) for branch, custody, source dependencies and acceptance. Recheck exact source and target before dispatch; no remote or live permission is granted by this packet.

## Outcome and boundaries

Build the dev-only KSM foundation and base E2 scrape limits. No node/exporter/service additions yet. This is a construction overlay, not independently activated.

**Requires:** 01 integrated; frozen G1 chart/pin/permissions and exact observed coverage rows in NATIVE-INPUTS; conditional Job/list/degradation proof assigned to G5.

**Exclusive write owners:** `values/profiles/dev/prometheus.yaml` (new), `locks/e2-images.tsv` (new), `tests/e2-collection.test.mjs` (new), `coverage/inventory.json` (new); later metric owners append narrowly; 08 owns artifact integration.

**Collisions:** Serialize all writes to dev Prometheus overlay and e2-collection test with 03/04/05/06 enrollment; 05 also edits helper lock.

No unrelated cleanup, E1 re-certification, release mutation, paid work, external telemetry, auto-recovery or permission expansion. No implementation of a missing native fact by guess. This packet must not introduce a new public scope switch.

## Execution and closure

- [Tasks](TASKS.md) (one bounded card at a time; coordinator may execute directly).
- [Source map](SOURCE-MAP.md) (coordinator/reference, not wholesale worker preload).
- [Proof](PROOF.md) (assigned source boundary; no shared-cluster command unless separately authorized).

**Downstream obligation:** 03/04/05/06 share overlay only under exclusive path ownership; 07 consumes G1 metric contracts; 08 owns exact render.

At source closure: retain actual command/result, changed paths, commit, failed/not-run evidence and durable limitations. Transfer remaining joint proof to the Design, archive this Change before joining the Design branch only if its assigned gate passed. Otherwise leave it open. Do not merge main or dispatch another uncommissioned Change.
