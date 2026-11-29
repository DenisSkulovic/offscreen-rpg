# API-E1-01 | inspected source and ownership

Main `579aa750333be3df2b7ca23b5c1328962d74a27a`. Current accepted candidate `52fafa61558bc6b85077da0c174498f07ce59ace`. Paths relative to repository root; new artifacts are explicitly identified in TASKS. DER-dependent anchors refer to current pre-correction source and frozen corrected postconditions, not claims of implemented predecessor code.

apps/agent-worker/src/workloads/storyteller/profile.ts owns DEFINITION_ID, MODEL_ID, INPUT_LIMIT, COMPLETED_TEXT, INSTRUCTIONS, DEFINITION, StorytellerResultV1, isValidInput, parseMission, createMission, deniedResult, parseResult. Actual consumers: workflow.ts, models/synthetic.ts, client/execution.ts, client/proof.ts, client/replay.ts, test/profile.test.mjs. Preserve these import paths via an exact re-export, not duplicate code. `pnpm-workspace.yaml` already includes packages/domain/*; API tsconfig rootDir '.' -> dist/src/foundation/main.js; temporal runtime tsconfig rootDir src -> dist/client.js. Existing pins: Nest 12.0.3, Express 5.2.1 installed, Temporal Client/Common/proto 1.24.0, TypeScript 5.9.3. No dependency version upgrade. Existing Agent Core pure root exports missionWorkflowId and types. Existing app build receipt parses apps/agent-worker lock importer; preserve every existing pin/plugin assertion.

**Write collision:** Lockfile and apps/api/package.json shared with NEXT-E1; exclusive writer, preserve its legacy adapters. Do not edit another branch or generated lock snapshot.

**Preservation:** existing legacy API/Next routes, Worker-only profile and default/release graphs, no real provider/game effects. No broad search or redesign delegated; confirm named anchors and predecessor signatures only. Material discrepancy stops affected task.
