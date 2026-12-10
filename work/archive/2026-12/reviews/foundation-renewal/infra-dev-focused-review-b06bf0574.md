# INFRA-D01 / DEV-D01 | Focused independent review receipt

**Standing:** owner supplied the independent reviewer report on 2026-12-03, bound to `b06bf0574fb1aeb44edee769d7d4d0b4b4cfe704`. This is a compact transcription of the supplied verdict, not a new independent review of its corrections. Reviewer reported HEAD equal to the candidate, clean tree, read-only inspection of pass 04, both canonical designs, every counterpart delta and source spot-checks. No runtime, cluster or DB operations. No Critical or High findings. Recommendation: ratify both designs once M-1's five stale API/DB lines are corrected; remaining Medium trims before construction planning, not ratification blockers.

## Pass 04 disposition

- H-1 resolved: DEV drops registry, allocator, slots, Tilt and dev Kind from ordinary development (100–300 estimated glue lines); INFRA uses native upstream charts; classify actual verification/monitoring callers. Some residual custody remains (M-3/M-4).
- H-2 resolved except retained Redis: normal S3/Temporal provisioning and proof removed; RabbitMQ/operator proposed retirement subject to owner approval; Redis dedicated rework correct; package disposition owner missing (L-1).
- Accepted H-3 resolved: remove UID fencing, custody journal, operator recovery protocol and blanket upgrade drain. On-demand Kind retained; separate migration Job before Helm is conventional and justified because a hook cannot confirm old writer settlement. Remaining target ambiguity M-2.

## Findings and recommendations

| Finding | Reviewer evidence and smallest correction |
| --- | --- |
| M-1 (ratification condition) | API README 19/64 still says container watch/Tilt; RUNTIME 40 says dev 45s Pod grace. DB README 12/22 says stopped-slot/owned-slot migration/Live Update. Correct to host watcher, per-worktree Compose DB and stopped-worktree migration. |
| M-2 | INFRA E1 8 permits old or fresh cluster, 21 hardcodes legacy context and 25 mentions legacy capacity. Choose new on-demand one-node test cluster with dedicated CNPG; legacy recovery-only. Existing chart `_helpers.tpl` 1,089 lines: jsonFrom, dev/release/section switch, namespaces (188–218), Worker/agent-worker/authority/api-foundation roles. Existing external game-edge-route.yaml enumerates prefixes. Replace with plain Web/API deployments/services, one HTTPRoute, migration Job flag + helm template --show-only; mine old chart only for needed settings. |
| M-3 | DEV README 23/25 overbuilds hash/owner markers/context/volume/grant checks. Generate project name and ports once in ignored worktree env; drop custom labels, daemon check and recurring start grants. Keep loopback, distinct ports/roles, no automatic reset/adoption/deletion. |
| M-4 | DEV README 29 flock and automated residual borrower/listener checks disproportionate to dedicated DB. Stop app before DDL as runbook; native advisory lock (`packages/foundation/db/src/migrations/migrate.ts:75`) serializes migrators. Release settlement unaffected. |
| L-1 | Assign disposition items for object-storage/document-versioning, RabbitMQ/cert-manager and legacy recovery-only paths; no indefinite unnamed custody. |
| L-2 | Replace blanket AuthN slot reinterpretation with direct affected-line corrections before planning. |
| L-3 | Manual dependency rebuild/restart is reasonable initially; native turbo watch only if measured need. No bespoke watcher. |

## Accepted and outstanding

Reviewer accepts separate runtime/migrator/Web/owner credential boundaries, default DDL drain with verified no-op/proven compatibility exception, no automatic DB/Helm rollback, legacy data protection and separate disposition, Redis with no readiness gate, fixed variable loopback Web port and unchanged exact SSR/API/security. No general app architecture reopened.

Expected unimplemented source: root dev scripts still call dev-tilt.mjs; API dev uses compile-watch.mjs; Web dev/start use OFFSCREEN_WEB_PROFILE=local-compat; no compose.yaml or infra/development; CLI lacks DB_MIGRATION_DATABASE/DB_MIGRATION_ROLE handling; external HTTPRoute lists old prefixes. Native proof NOT RUN: pnpm/Turbo signals, two-worktree ports/cookies/databases, GitHub loopback callback, Kind image loading, N -> N+1 no-op/append/failure/unknown. Fresh caller/resource census required before demolition.

## Author disposition (not independent re-review)

M-1 accepted and corrected. M-2 accepted: `kind-offscreen-test` only, plain chart, old estate recovery-only. M-3 accepted except the inexpensive checkout-derived project-name validation remains to prevent copied config selecting another worktree; no labels, daemon fingerprint or routine grant audit. M-4 accepted for trusted per-worktree development: remove flock/recurring scanner, explicit operator stop and resolve uncertain shutdown before DDL; preserve actual native shutdown proof and DB advisory lock/target/history/grant/settlement, unchanged release drain. L-1 accountable proposed dispositions recorded in INFRA E1, without selecting or commissioning work or setting an automatic deletion deadline. L-2 directly reconciled AuthN and Web active wording; L-3 unchanged. Catalog and stale counterpart summaries converge. Owner ratification pending; no construction or live permissions.
