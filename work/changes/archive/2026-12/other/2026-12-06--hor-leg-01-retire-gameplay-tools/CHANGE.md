# HOR-LEG-01 | Retire obsolete gameplay tooling

**State:** Done at integrated source scope on main, 2026-12-06. Integration `main`. Owner approved the four-file retirement conditional on actual obsolescence. Reviewed candidate `57ccd501bed0efa75512a9347ff87ab82e25e19a`; original base `d2e64f579caf2ed30db7c9b09b980fc54affc7f9`; independent review main `dc7810bba084f664114882242f3b7b542cea5fe4`; pre-join target `273c3fa1cad0c09ac618e3b95414336598746d2f`. Actual source squash: `50184adf6ed5658e88868c4d43150c84b42ec47c`.

## Outcome

Retired `scripts/repo-tools/story-play.mjs`, `story-session-report.mjs`, `story-session-report.test.mjs`, and `plan-storyteller-saved-repair.mjs` (1,415 removed physical lines). Added four absence assertions to the existing `root-command-surface.test.mjs`; forbidden root commands remain guarded. No current gameplay API, retired SQL/Chamber schema, or deleted Story Engine import is restored. Historical source: [exact pre-retirement revision](https://github.com/DenisSkulovic/offscreen-rpg/tree/d2e64f579caf2ed30db7c9b09b980fc54affc7f9/scripts/repo-tools).

## Acceptance and evidence

Independent source review delivered by the owner from a separate ChatGPT session: SOURCE ACCEPTED / guarded join, Critical 0, High 0, exact six-file source/packet diff; no overlap with Wave V or DEV at review; no independent runtime execution or exhaustive local caller census by reviewer. Local construction reported 2/2 PASS. Local integration custodian refreshed target and incoming branches, verified exact candidate/deletion blobs, checked remaining tracked references and diff whitespace, and ran `node --test --test-reporter=tap scripts/repo-tools/root-command-surface.test.mjs`: 2/2 PASS, zero failures, cancellations, skips or todo. Integrated-target focused test also 2/2 PASS; archived packet present and open packet absent.

No live data inspection or recovery operation; no database, evidence, migration, dependencies, other designs or infrastructure changed. Native/runtime qualification not assigned. Future diagnostics and repairs belong to Administration/DUR/Story Play against current contracts; retain historical source in Git, not an executable compatibility lane. MONO inventory remains revision-bound evidence; the actual retirement is now recorded in the Repository Health dossier.
