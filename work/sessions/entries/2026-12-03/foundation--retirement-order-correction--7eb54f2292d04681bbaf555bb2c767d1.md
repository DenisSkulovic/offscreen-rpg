# Foundation renewal | retirement order correction

**Date:** 2026-12-03. **Base:** main `aee84903a`. Supersedes the R1-R8 order in the convergence entry of the same day. Docs only; no checks run beyond reading source.

- R1 smoke runner was deleted before its caller: `inference/qualify.mjs:822` lazily imports it. Now one atomic join with the inference suite; order renumbered R1-R7 in DB CONSUMERS 3a.
- `storyteller-developer` is preserved (only a stale comment changes at R4); `identity-interface` belongs to AUTHN A1, not to a DB step.
- Paid path, `tools/inference-custody` and `usage` retire together at R6, behind the inactive-custody verification gate, so recovery authority is never removed before effectful invocation or without verification. Each join regenerates the lockfile; no deferred final lockfile join.
- INFRA E1 dev rewrite flag and immutable migration-input phrases aligned to WEB, DEV and DB.
