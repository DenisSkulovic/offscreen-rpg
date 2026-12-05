# WVW-06 | Retire the Agents skills runtime and tool discovery; add the terminal submission tool

**State: DONE at source scope 2026-12-05 (owner commission).** [Group](../../../../open/wave-v-writer/README.md). Source on `change/wvw-06-agents-skills-retirement` (daddca91b custodian deps, 37a5f9306). After merging WVW-R01: agents 120/0, models 120/0, agent-turn 46/0 (two discovery scenarios removed per S-1), typecheck:agent-turn and :agent-durable clean. test:agent-durable NOT RUN (needs Temporal; acceptance lead). Accepted deviations: new manifest refusal `invalid-terminal`; custodian widening of the Models lane terminal type to accept `{tool}`; test-side skill digest scheme. Recorded for WVW-08 (Medium): each final step gets the full `finalOutputTokens` cap, because steps report no usage; a final-phase mixed batch consumes more than one reserved attempt.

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

**OD-1 (approved, option (a)).** `@mastra/core` becomes a **test-only devDependency of `@offscreen/models`**. The custodian adds it before T02.

**S-1: remove tool discovery (approved).**

- **Delete:**
  - `composition/discovery.ts`;
  - `SELECT_TOOL_GROUP`/`select_tool_group_v1`;
  - the discovery state, exposure planning and staging in `run-turn.ts` (`:127–132`, `:199–216`);
  - the manifest `groups` and `selector` fields with their digests (`manifest.ts`);
  - the obsolete discovery tests.
- **Replacement.** The visible tools are the definition's authorized tool set.
- **Preserved:** tool authorization, batch admission, schema validation and exact effect handling.

**OD-3: terminal submission tool kind (approved).**

- **Terminal kind.** `terminal` gains `{tool: name}` beside `text | object`.
- **Singleton.** The submission call must be alone in its batch. A mixed batch is refused before any effect: every call gets a recoverable `submission-not-alone`.
- **`ok` (known-applied):** finishes the turn with the tool output. No further step.
- **`recoverable`:** the turn continues.
- **`unknown`:** stops with its `recoveryRef`, as today.
- **Final step.** The final-only step exposes only the submission tool, and `finalOutputTokens` reserves its input.
- The full contract is in the group README (OD-3).

**Authority.** FND E2 §2 skills row, FND-E2-D2, STO-E2-D1; agent-core amendment A2 (applied); agent-core Terminal output amendment (OD-3, R2); FND E2 §5a (S-1, R2).

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
