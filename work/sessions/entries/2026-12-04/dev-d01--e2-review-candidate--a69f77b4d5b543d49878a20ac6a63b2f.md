# DEV-D01 E2: registry evidence and source-level review candidate

**Owner receipt:** main `c65aca2d6cf5fb8e7a5d1efd5a2b9bf90fe3e466`, x86_64, Docker Compose v5.7.0, Buildx v0.38.1, all three registry indexes resolved with amd64 children, AWS CLI absent. Exact digests in [candidate](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--dev-d01-platform-services/E2-DRAFT.md). Owner-operated registry metadata only; no native service tests.

**Decisions proposed for review:** static SeaweedFS 4.54 identity/policy config, read-only IAM, distinct admin and restricted runtime pairs, explicit signed CreateBucket using existing package SDK (no AWS CLI/dynamic IAM provisioning); Redis pinned UID/GID 999, private hash-only ACL and precise RESP2 handshake; Temporal pinned CLI persistent SQLite, namespace and UI flags. Existing default PostgreSQL loop and E1 remain unchanged. Review source-level candidate, not qualified runtime. No production/source, secret, resource or paid-provider operations.

**Open:** counterpart custody, native image entrypoints/health/UID/mount/permission behavior, exact security/support checks, installed Compose fixture, two-checkout proof and actual resource use. Archive movements since prior baseline do not close native gates. No ratification, Ready, commission or deployment. Independent review is next; scope-specific holds remain until resolved.

**Publication revalidation:** `139d294e320f24abd4d7c38ae4fd960b56b00d50`; same-version MONO catalog migration and mechanical archive links reconciled. API/Web startup and S3 SDK unchanged; catalog definitions inspected; lock/build receipt reported by constructor, not rerun. Native proof standing unchanged.
