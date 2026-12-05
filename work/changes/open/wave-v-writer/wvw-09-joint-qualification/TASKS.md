# WVW-09 | Tasks (PLANNED)

**Writes:** only `packages/domain/story-play/test/{integration/writer-joint.integration.ts,fixtures/**}` and the package's `test:integration` script line. The script is a `scripts` edit, not a dependency edit.

## T01 | Scripted scenario | PLANNER-READY

- **DEPTH:** high: joint evidence.
- **Requires:** WVW-08 joined.
- **May write:** `test/fixtures/scripted-writer.ts`, `test/integration/writer-joint.integration.ts`.
- **Read:**
  - CHANGE scenario;
  - `agents/test/fixtures/scripted-ports.mjs`;
  - WVW-08 `runWriterTurn`, `submit_proposal` (seal), `commitPublication`, `readArchive`; WVW-07 `resolveWorkingEffect`;
  - WVW-07 `test/fixtures/rows.ts`.
- **Algorithm:**
  - The scripted `generateStep` returns fixed tool-call batches per step. It inspects the previous tool results only to select the scripted branch (for example on a `StaleFileError`).
  - The model makes no direct database calls. Database access is limited to the fixture rows and the concurrent-write injection.
- **Test:** the scenario plus the CHANGE assertions table.
- **Negative:** the suite fails if any step runs a provider or network call. It runs with no egress, as in the Models `unshare` pattern, or with a fetch guard.
- **Stop:** a case needs a production publish entry. That breaches PD-2.
- **Receipt:** case list.

## T02 | Run and receipt | PLANNER-READY

- **Requires:** T01.
- **May write:** `package.json` (`test:integration` script only); the PROOF receipt section.
- **Algorithm:** `pnpm --filter @offscreen/story-play build && DB_TEST_ADMIN_URL=… pnpm --filter @offscreen/story-play test:integration`, run serially after the other native suites.
- **Stop:** no disposable cluster is available. Record NOT RUN with the reason.
