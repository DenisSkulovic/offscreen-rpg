# WVW-06 | Source map

Observed at `main` `5a11570e9`.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/agents/src/skills/{parse,bundle,source,activation}.ts` | 629 lines; exported via `composition/index.ts:26–42` | Delete |
| `src/turn/control-tools.ts:1` | `SKILL_CONTROL_TOOLS = ['load_skill_v1','read_skill_resource_v1']` | Delete |
| `src/turn/run-turn.ts:12, :48, :289–290` | Imports the control tools; `LOAD_SKILL` must be alone in a batch | Remove the rule |
| `src/composition/manifest.ts:21, :188` | `ManifestSkill{id, version, digest, attachment}` | Keep |
| `packages/ai/models/test/integration/agent-turn.test.ts:40–117, :541` | Scripted `load_skill_v1`/`read_skill_resource_v1` | Rename to `skill`/`skill_read` |
| `packages/ai/models/test/integration/durable/activities.ts:5–6, :30, :114, :222–265, :426–432` | `skillTools`, `SKILLS_ROOT` points into the agents fixtures, commit/release | Migrate |
| `packages/ai/models/package.json` | `@offscreen/agents` devDependency; no Mastra | OD-1 (a): add `@mastra/core` dev |
