# WVW-09 | Tasks

**Writes:** only `packages/domain/story-play/test/{integration/writer-joint.integration.ts,fixtures/**}` and the package's `test:integration` script line. The script is a `scripts` edit, not a dependency edit.

## T01 | Scripted scenarios | initialization and opening-start pass; continuation 1 stops on unknown-effect

- **DEPTH:** high: joint evidence.
- **Requires:** WVW-08 joined.
- **May write:** `test/fixtures/{scripted-writer,prepared-release}.ts`, `test/integration/writer-joint.integration.ts`.
- **Read:**
  - CHANGE scenarios A and B and the assertions;
  - `agents/test/fixtures/scripted-ports.mjs`;
  - WVW-08 `runWriterTurn`, the seal, `publishGenerated`, `publishPreparedOpening`, and the archive reads;
  - WVW-07 `admitInTransaction`, `resolveWorkingEffect`, `eraseContent`, and the fixtures.
- **Algorithm:**
  - `prepared-release.ts` builds a fixture release `{key, version, digest, passage, documents, offeredIntentions}` with three intentions; Scenario B's decision chooses option 1.
  - Scenario A launches with `opening_policy = hold` and reaches the opening through an `opening-start` command.
  - The scripted `generateStep` returns fixed tool-call batches per step. It inspects previous results only to choose the scripted branch.
  - The model makes no direct database calls. Database access is limited to fixtures, concurrent-write injection, and the deliberate constraint-violation cases.
- **Negative:** the suite fails if any step makes a provider or network call. It runs with no egress (the Models `unshare` pattern) or behind a fetch guard.
- **Stop:** a case needs a production publish or admission entry (PD-2).
- **Receipt:** the case list.

## T02 | Run and receipt | NOT PASSED (joint file 10 pass / 5 fail; write create and multi-page grep corrected; continuation 1 is unknown-effect)

- **Requires:** T01.
- **May write:** `package.json` (the `test:integration` script only); the PROOF receipt section.
- **Algorithm:** `pnpm --filter @offscreen/story-play build && DB_TEST_ADMIN_URL=… pnpm --filter @offscreen/story-play test:integration`, run serially after the other native suites, on Node 24.19.0.
- **Stop:** no disposable cluster is available. Record NOT RUN with the reason.
