# AGF-00 | Legacy agent retirement

**State:** PROPOSED. Gated on owner decisions D1 (H01 closure) and D3 (dependency removals), plus D2 for the optional Models scope ([record §13.5](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md#135-owner-decisions-this-section-prepares)). Source-dependent on AGF-02 joined. Focused readiness check after the owner decides D1–D3. Not commissioned. Group: [agent-foundation](../README.md).

**Authority:**

- [Record §13.3–13.4](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md#133-replacement-postcondition-and-ai-d01-h01): replacement postcondition and the H01 census.
- [AI-D01 pass 01](../../../../designs/archive/ai-foundation/committee/pass-01.md) AI-D01-IR-H01: retire affected source, tests, exports and lock references atomically, keep history and provenance, rebuild the workspace and verify no references.

**One outcome.** The integration branch carries one agent implementation, not two. After this Change:

- `@offscreen/agents` exports only `./turn` and `./composition`, with no root export, and depends only on `ai`, `zod` and `yaml` at runtime.
- The legacy mission engine, its tests, fixtures and test tsconfig are gone.
- `@offscreen/storyteller-developer`, the legacy engine's only importer, which itself has no consumer, is gone.
- `@temporalio/vercel-ai-sdk` and its seven workspace overrides, `@ai-sdk/mcp`, the `long` and `protobufjs` pins, `@temporalio/workflow` and `@ai-sdk/provider` leave the Agents manifest. The storyteller-developer importer leaves the lockfile.
- Canonical and package-map documentation describes only what remains, with links to the pre-retirement revision for history.
- **With D2 only:** the Models pre-SDK utilities (`src/{routing,requests,providers}/**`, `src/execution/model-result.ts`, root export and five unit tests) are gone too, leaving `execute-generation.ts` and `stream-guard.ts`.

**Why a separate Change.** It deletes a second workspace, edits the lockfile and workspace overrides through the custodian, rewrites platform documentation and depends on an owner H01 decision that the READY AGF-02 does not need.

**Why after AGF-02.** With no new source, the Agents `tsc` include and `node --test` glob would be empty and fail (readiness TS18003). After AGF-02 the package still builds and tests. No consumer is affected at any point: the census found none.

**Before E1 acceptance.** AGF-00 must be joined before E1-A acceptance and main integration. Joining it straight after AGF-02 is recommended.

**Scale:**

- 3 tasks: T01 Agents, T02 storyteller-developer and docs, and T03 Models (D2 only). The custodian's dependency step runs inside T01/T02 under the join lock.
- About 26 deleted Agents paths and 11 storyteller-developer paths; with D2, about 20 Models source paths and 5 tests.
- About 2.9k lines deleted from Agents, about 1.3k from storyteller-developer and, with D2, about 5.0k from Models.
- Roughly 8 documentation files edited.

**Preserved:** Git history and receipts; the guarantees already in [inference](../../../../../docs/technical/platform/inference.md) and [spending](../../../../../docs/technical/platform/spending-and-entitlements.md); C01, H02, LLM-IR holds; dev and lab Temporal namespaces (nothing is deleted there); `tools/dev-environments` (its string-only `agent-core-e1-` validator is recorded for that owner).

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).
