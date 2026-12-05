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
| `src/composition/discovery.ts` (78 lines); `manifest.ts:138, :162, :203`; `run-turn.ts:127–132, :199–216` | Group discovery, `select_tool_group_v1`, descriptor ceiling 16 KiB | Delete (S-1) |
| `packages/ai/models/test/integration/agent-turn.test.ts:172–207`; `agent-turn/fixtures.ts:711` | Discovery stress scenario and the CAP group-set helper | Delete (S-1); other scenarios kept |
| `src/composition/assemble.ts:31, :197`; `manifest.ts:34, :142, :221`; `src/turn/ports.ts:8`; `outcome.ts:28–29` | `terminal: 'text' \| 'object'` | Add `{tool}` and `submitted` (OD-3) |
| `src/turn/run-turn.ts:123–126, :177–194` | One final-only step, tool-free; an object terminal returns at once | Final phase with reserved submission attempts (OD-3) |
