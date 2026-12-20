# ILL-E1 | Participant-requested passage illustrations

**State:** Done

Builds [ILL-D01](../PROPOSAL.md): an asynchronous, funded fal image job that illustrates one published passage, provider-free in development and tests, with live generation disabled.

**Standing:** selected directly by the owner on 2026-12-20 (the whole initiative, with live generation, provider spend, deployment and database migration excluded). ILL-01 is under way as independent source work. Baseline decisions OD-1 to OD-4 approved by the owner on 2026-12-20.

**Branch:** `implementation/image-generation`, cut from `main` 95c26786b. Issues merge into it; it joins `main` only with ILL-02, because `@offscreen/images` has no consumer before Story Play's illustration Activities and the structure gate's unused-code check refuses it alone.

## Issues

| Issue                                              | Outcome                                                                                                            | Owns                                                                                                                            | Depends on                                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| [ILL-01](ill-01-image-provider/ISSUE.md)           | `@offscreen/images`: fal and scripted generators, acquisition, validation, configuration guide                     | `packages/ai/images`, `pnpm-lock.yaml` (one dependency)                                                                         | none                                                                                                                               |
| [ILL-02](ill-02-story-play-illustrations/ISSUE.md) | Story Play illustration: requirements, record and migration, admission, Workflow, publication, asset read, erasure | `packages/domain/story-play`, a migration in `packages/foundation/db`, `tools/db-migrations` registry, product and system pages | OD-1 to OD-4; USG-D02-02 on the branch it builds on; TP-03's Story Play table changes; the next free migration number at that time |
| [ILL-03](ill-03-api-worker-illustrations/ISSUE.md) | API routes, Worker registration and composition                                                                    | `apps/api`, `apps/worker`                                                                                                       | [ILL-02](ill-02-story-play-illustrations/ISSUE.md)                                                                                 |
| [ILL-04](ill-04-browser-illustrations/ISSUE.md)    | Browser illustration, pending and failed states, request control                                                   | `packages/web/story-play`                                                                                                       | [ILL-03](ill-03-api-worker-illustrations/ISSUE.md)                                                                                 |

## Coordination

- **Usage metering (USG-D02-E1).** ILL-02 opens its operation with one allocation on route `image` / supplier / model (USG-9, USG-16, USG-62), which exists only once USG-D02-02 is on the branch ILL-02 starts from. No interim ledger, no capless operation.
- **Text persistence (TP-E1).** TP-03 cuts Story Play's passage text over; ILL-02 reads the published passage through whatever read is current on its base.
- **Billing.** No dependency: illustrations are settled through Usage only.
- **Shared files.** ILL-01 adds only the new package's importer entry to `pnpm-lock.yaml` (no third-party dependency); a later merge regenerates it from the merged manifests rather than hand-resolving it.

## Acceptance and remaining obligations

All four issues are joined on `implementation/image-generation` (pushed 2026-12-20, pre-push 137/137 tasks, 3 min 48 s). Not accepted by the owner.

- **Evidence.** Scripted browser journey `apps/web/e2e/first-story/illustration.spec.ts` PASS on a disposable stack (last on 93f11a68b, 30 s) (offer with maximum, pending, image shown while reading and choosing continue; owner 200, anonymous 401, other user 404). Story Play illustration durable 16/16, illustration, erasure and late-work integration 29/29, unit 52/52; images 58/58; API and Worker focused tests PASS; web story-play 38 pass. Built-result review: changes requested (2 High), fixed, focused confirmation approved with no Critical or High open.
- **Acceptance.** The owner directed the merge to main on 2026-12-20 after the scripted journey was demonstrated (last on 93f11a68b). Live activation and its blockers continue in [live illustrations](../../../backlog/live-illustrations/PROPOSAL.md).
- **Merged.** USG-D02-E1 and TP-E1 were already on main. USG-D02-E1 and TP-E1 are on main; the epic merged main 8c8fe7bdb and the illustration migration is `0030_story_illustration`.
- **OD-5.** A requester removed before publication still bears the cost (decided by convention; [proposal](../PROPOSAL.md)).
- **Live-activation blockers (OD-3, OD-4).** Supplier-reported settlement evidence; deletion of stored bytes; fal-side privacy qualification, including whether `initial_acl` is honored on the shared endpoint (one authorized live call); explicit spend permission.
- **Residual Medium and Low findings (not blocking).** No test removes a member between authorization and send; a timed-out job can overrun its deadline by one polling interval; `failIn` re-takes a lock its callers hold; `generatorOf` opens a transaction per call; development databases that ran the Usage branch's local `0025` need a reset.
