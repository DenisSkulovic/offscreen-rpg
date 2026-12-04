# AGF-00 | Legacy agent retirement

**State:** PROPOSED; scope owner-approved 2026-12-05 (D1, D2, D3 with corrections, D4: [acceptance](../../../../designs/committee/foundation-wave-iv/OWNER-ACCEPTANCE.md#owner-decisions-d1d4-2026-12-05)). Source-dependent on AGF-02 joined. Its focused readiness check runs at that dependency boundary. Not commissioned; Wave IV construction is held until Wave III closes. Group: [agent-foundation](../README.md).

**Authority:**

- [Record §13.3–13.4](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md#133-replacement-postcondition-and-ai-d01-h01): replacement postcondition and the H01 census.
- [AI-D01 pass 01](../../../../designs/archive/ai-foundation/committee/pass-01.md) AI-D01-IR-H01: retire affected source, tests, exports and lock references atomically, keep history and provenance, rebuild the workspace and verify no references.

**One outcome.** The integration branch carries one agent implementation, not two. After this Change:

- `@offscreen/agents` exports only `./turn` and `./composition`, with no root export, and depends only on `ai`, `zod` and `yaml` at runtime.
- The legacy mission engine, its tests, fixtures and test tsconfig are gone.
- `@offscreen/storyteller-developer`, the legacy engine's only importer, which itself has no consumer, is gone.
- `@temporalio/vercel-ai-sdk` and its seven workspace overrides, `@ai-sdk/mcp`, the `long` and `protobufjs` pins, `@temporalio/workflow` and `@ai-sdk/provider` leave the Agents manifest, each only after a usage check across surviving source, tests, build configuration and tooling. The storyteller-developer importer leaves the lockfile.
- Canonical and package-map documentation describes only what remains, with links to the pre-retirement revision for history.
- **Models (D2, approved):**
  - The pre-SDK utilities (`src/{routing,requests,providers}/**`, `src/execution/model-result.ts`, `src/index.ts`) and their five unit tests are gone. `execute-generation.ts`, `stream-guard.ts`, their tests and the native adapter suites remain.
  - The `.` export is replaced by an explicit restrictive map, `"exports": { "./package.json": "./package.json" }`. No deep import of `dist/**` and no public funded entrypoint is possible.
  - Zod moves from `dependencies` to `devDependencies` (same pin), because `openrouter-adapter.test.ts` and `generation-policy.test.ts` import it.
  - The C01 obligations and regression cases of the deleted code are recorded in [inference](../../../../../docs/technical/platform/inference.md#c01-obligations-carried-from-the-retired-pre-sdk-utilities-owner-d2-2026-12-05). They are not reconstructed here and not claimed satisfied.
- Neither package's `dist/` keeps compiled legacy output.

**Why a separate Change.** It deletes a second workspace, edits the lockfile and workspace overrides through the custodian, rewrites platform documentation and depends on an owner H01 decision that the READY AGF-02 does not need.

**Why after AGF-02.** With no new source, the Agents `tsc` include and `node --test` glob would be empty and fail (readiness TS18003). After AGF-02 the package still builds and tests. No consumer is affected at any point: the census found none.

**Before E1 acceptance.** AGF-00 must be joined before E1-A acceptance and main integration. Joining it straight after AGF-02 is recommended.

**Scale:**

- 3 tasks: T01 Agents, T02 storyteller-developer and docs, and T03 Models. The custodian's dependency step runs inside T01/T02 under the join lock.
- About 26 deleted Agents paths, 11 storyteller-developer paths, and about 20 Models source paths plus 5 tests.
- About 2.9k lines deleted from Agents, about 1.3k from storyteller-developer and about 5.0k from Models.
- Roughly 8 documentation files edited.

**Preserved:** Git history, receipts and operator evidence (no external history or financial record is deleted); the guarantees already in [inference](../../../../../docs/technical/platform/inference.md) and [spending](../../../../../docs/technical/platform/spending-and-entitlements.md); C01, H02, LLM-IR holds; dev and lab Temporal namespaces (nothing is deleted there); `tools/dev-environments` (its string-only `agent-core-e1-` validator is recorded for that owner).

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).
