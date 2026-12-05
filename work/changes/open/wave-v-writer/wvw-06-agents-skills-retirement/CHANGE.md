# WVW-06 | Retire the Agents skills runtime

**State: PLANNED and PLANNER-BLOCKED on OD-1.** Not commissioned and not reviewed. [Group](../README.md). Branch `change/wvw-06-agents-skills-retirement`. Depends on WVW-05 and the OD-1 owner decision.

**Outcome.** This is the replacement half of FND-E2-D2 and STO-E2-D1. The amended agent-core skills clause is already applied.

**Deleted from Agents:**

- `packages/ai/agents/src/skills/{parse,bundle,source,activation}.ts` (629 lines);
- `src/turn/control-tools.ts` and its `SKILL_CONTROL_TOOLS` export (`turn/index.ts:2`);
- the `LOAD_SKILL` singleton rule (`run-turn.ts:12`, `:48`, `:289–290`);
- the skill exports in `composition/index.ts:26–42`;
- `test/unit/skills.test.mjs` and `test/fixtures/skills/**` (moved, see below);
- skill cases in `turn-core.test.mjs`;
- the `yaml` dependency (custodian), when no other importer remains.

**Kept:** `ManifestSkill` in `manifest.ts:21` as the digest record. Mastra skills are recorded as `{id: name, version, digest, attachment}`.

**Models specimen migration.** `test/integration/agent-turn.test.ts:40–117, :541` and `test/integration/durable/activities.ts:30, :114–265` move from `load_skill_v1`/`read_skill_resource_v1` to WVW-05 `skillToolBindings` over an `InMemoryBlobStore` + `CompositeVersionedSkillSource`. The skill fixtures move to `packages/ai/models/test/fixtures/skills/`. The assertions keep their meaning:

- the skill is loaded once;
- the digest is equal;
- a resource read follows the load.

The "skill state lost across Workers" limitation comment (`activities.ts:5–6`) disappears, because Mastra reads the pinned version on each call.

**OD-1.** This migration needs `@mastra/core` as a **devDependency of `@offscreen/models`**, which is outside the ratified pin list (Candidate §5 item 4). Owner options:

- (a) approve the test-only devDependency (recommended);
- (b) drop the skills scenarios from the Models specimen. This narrows accepted E1-A proof;
- (c) defer this Change to step 5.

Until the owner decides, this Change is not dispatchable. The writer is not affected.

**Authority.** FND E2 §2 skills row, FND-E2-D2, STO-E2-D1; agent-core amendment A2 (applied).

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
