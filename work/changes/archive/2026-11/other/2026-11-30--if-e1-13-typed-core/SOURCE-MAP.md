# IF-E1-13 | source map

Verified `5d2e36946ad2e9237a445d86e64c5d41bd7d001c` via unchanged executable snapshot `f0f842241e1787b22faf89bf257f5e42325e9d83`; local working trees unobserved.

`packages/ai/agent-core/src/index.ts::missionWorkflowId`, `missions/validate.ts::admitMission`, `runtime/execute.ts::executeMission`, `loop/generate.ts::generateMission`, `tools/dispatch.ts::createSdkTools`, `policy/limits.ts::createMissionLedger,resolveOutcome` remain unchanged. New functions use same pinned `ai` 7.0.183 and Temporal plugin 2.0.0. Installed `generate-text/output.ts` uses `Output.object` schema and parses on non-tool finish; explicit terminal predicate required. API branch changes Worker app, not these new Core paths.

IR-H02 contract anchor: [WIRE-CONSTRUCTION §2.1](../../../../open/inference-foundation/WIRE-CONSTRUCTION.md#21-exact-approved-recipe-specimen-ir-h02). Data-only copies in 04/13 and pinned authority digest in 07; actual guarded execution consumes sourceDigest, not caller text. No new package/dependency edge.
