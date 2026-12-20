# ILL-E1 | Participant-requested passage illustrations

**State:** In progress

Builds [ILL-D01](../PROPOSAL.md): an asynchronous, funded fal image job that illustrates one published passage, provider-free in development and tests, with live generation disabled.

**Standing:** selected directly by the owner on 2026-12-20 (the whole initiative, with live generation, provider spend, deployment and database migration excluded). ILL-01 is under way as independent source work. Baseline decisions OD-1 to OD-4 approved by the owner on 2026-12-20.

**Branch:** `implementation/image-generation`, cut from `main` 95c26786b. Issues merge into it; it joins `main` only with ILL-02, because `@offscreen/images` has no consumer before Story Play's illustration Activities and the structure gate's unused-code check refuses it alone.

## Issues

| Issue                                              | Outcome                                                                                                            | Owns                                                                                                                            | Depends on                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [ILL-01](ill-01-image-provider/ISSUE.md)           | `@offscreen/images`: fal and scripted generators, acquisition, validation, configuration guide                     | `packages/ai/images`, `pnpm-lock.yaml` (one dependency)                                                                         | none                                                                                                                               |
| ILL-02                                             | Story Play illustration: requirements, record and migration, admission, Workflow, publication, asset read, erasure | `packages/domain/story-play`, a migration in `packages/foundation/db`, `tools/db-migrations` registry, product and system pages | OD-1 to OD-4; USG-D02-02 on the branch it builds on; TP-03's Story Play table changes; the next free migration number at that time |
| [ILL-03](ill-03-api-worker-illustrations/ISSUE.md) | API routes, Worker registration and composition                                                                    | `apps/api`, `apps/worker`                                                                                                       | ILL-02                                                                                                                             |
| ILL-04                                             | Browser illustration, pending and failed states, request control                                                   | `packages/web/story-play`                                                                                                       | ILL-03                                                                                                                             |

## Coordination

- **Usage metering (USG-D02-E1).** ILL-02 opens its operation with one allocation on route `image` / supplier / model (USG-9, USG-16, USG-62), which exists only once USG-D02-02 is on the branch ILL-02 starts from. No interim ledger, no capless operation.
- **Text persistence (TP-E1).** TP-03 cuts Story Play's passage text over; ILL-02 reads the published passage through whatever read is current on its base.
- **Billing.** No dependency: illustrations are settled through Usage only.
- **Shared files.** ILL-01 adds only the new package's importer entry to `pnpm-lock.yaml` (no third-party dependency); a later merge regenerates it from the merged manifests rather than hand-resolving it.

## Acceptance and remaining obligations

Recorded here as each issue joins. Nothing is accepted yet.
