# MONO-D01 | A/B construction register

**Proposed, not Ready or commissioned.** Ratified `d8adcf42123276027dcb9caea51a6c7044465af8`; [owner acceptance](../../../designs/open/monorepo-engineering/OWNER-ACCEPTANCE.md), [review](../../../designs/open/monorepo-engineering/AB-REVIEW.md). Planning main `6bd3621a11feb8653702ed95ec1c311c22f27ff7`. Target `implementation/monorepo-engineering` (create only after commission from current main containing reviewed packets); use linked `change/<id>-<slug>` per Change, normal branch guard/join lock/archive/retire. No foundation-batch direct-main exception.

| Change | Outcome | Predecessor / custody | Standing |
|---|---|---|---|
| [MONO-D01-01](mono-d01-01-command-ci/CHANGE.md) | A1 command and CI repair | independent; root manifest, CI and current retirement custody | Proposed |
| [MONO-D01-02](mono-d01-02-web-lint/CHANGE.md) | A2 production direct lint | independent; lint/config and stack-web rule | Proposed |
| [MONO-D01-03](mono-d01-03-catalogs/CHANGE.md) | B1 shared exact catalogs | A1 root manifest join; exclusive manifest/lock; refresh after CACHE/OBJ/DOC/AI manifest changes | Proposed, dependency-gated |
| [MONO-D01-04](mono-d01-04-tasks/CHANGE.md) | B2 native tasks | A1/B1 joins, refresh exact scripts/callers; A2 required for joint acceptance | Proposed, planner-held at generated-output/caller proof boundary |

A1/A2 may be independent worktrees, but one inexpensive coordinator/worker per Change, serial dispatch inside each. A1/A2 do not touch lock; B1 sole writer for catalog-only lock update, B2 has no lock delta. Separate capability owners retain their actual package contract and lockfile custody; reconcile accepted dependency edits first, never overwrite current manifests. M01 `tools/verification` pg remains DB-owner conditional; no speculative install or D08 resurrection. If material predecessor source differs, planner issues focused refresh, not agent research. C and D remain held. Owner/acceptance lead executes actual disposable PostgreSQL CI and pruned/full workspace qualification only when expressly authorized; no live provider, release, migration or legacy resource operation. No merge to main before accepted source and required proof; separate native activation elsewhere. Queue unchanged.
