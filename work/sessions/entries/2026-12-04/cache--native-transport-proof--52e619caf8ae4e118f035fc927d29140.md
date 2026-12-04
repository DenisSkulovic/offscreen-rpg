# CACHE-D01 | Native SDK transport proof and candidate reconciliation

**Date:** 2026-12-04. **Reviewed and diagnostic census main:** `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18`. Prior draft publication `074d6e9bedfbbd9127eb28b46867d1a4a851bd8a`.

Owner requested continuation and ran the disposable diagnostic. Returned four PASS probes (pending connect, pending reconnect, AUTH handshake, queue recovery) on Node v24.19.0 with exact redis 6.4.0. No real Redis, ACL, TLS or package integration was run. See [E1 draft](../../../designs/open/cache/E1-DRAFT.md) for precise receipt and limitations. The source census returned 14 external paths; current API/Web manifests have no Redis/cache dependencies. Remaining environment-key/test assertion inventory is a construction-planning prerequisite, not a new lifecycle framework.

Author proposal: select exact 6.4.0 native client and destroy; preserve the tiny caller deadline rather than experimental rejectInFlight; explicit native backoff callback because socket inactivity default otherwise stops reconnecting. Production timings remain proposed; actual transport probe uses shorter timings. No claim of independent ratification. Reconciled current host development and dedicated test deployment runbooks, including fixed API port 3001 and role-specific ignored config. DEV/INFRA acknowledgements and server image/chart remain open. No app wiring, cluster mutation or runtime edit.

Next: publish and freeze the reconciled package design candidate, independent defense under the existing committee method, then owner ratification; no implementation commission yet. Continue coordination for service integration and retain all legacy resources.
