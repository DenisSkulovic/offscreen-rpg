# AGF-03 | Source map

Observed at `main` `083c20c13`. Rows marked *(AGF-02)* are that Change's planned postconditions.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/agents/package.json` | `"yaml": "2.9.1"` in `dependencies` at integration `a9805fd50` | None |
| `pnpm-lock.yaml` | Agents importer `yaml: 2.9.1` at `a9805fd50` | None |
| `src/composition/index.ts` *(AGF-02)* | `./composition` barrel | Add named exports `prepareSkillBundle`, `createDirectorySkillSource`, `skillTools` |
| `src/tools/local-tool.ts` *(AGF-02)* | `bindLocalTool` | Consumed, not edited |
| new `src/skills/parse.ts` | — | Frontmatter boundary, fatal UTF-8 and the `yaml` AST profile (SKL §4) |
| new `src/skills/bundle.ts` | — | `prepareSkillBundle`, resource profile, ceilings, digest (SKL §5) |
| new `src/skills/source.ts` | — | Directory adapter: bounded enumeration; refuses symlinks, special files and hard-link aliases; path in, `{path, bytes}[]` out |
| new `src/skills/activation.ts` (a reconciled addition to the record §3.3 shape, readiness F15) | — | `load_skill_v1` and `read_skill_resource_v1` trusted bindings (SKL §6). Pending/active reservation. Already loaded = known successful no-op. Unknown ref or unavailable digest = `recoverable` `not-available`. |
| new `test/fixtures/skills/{evidence-review,scoped-revision}/**` | Specimens exist under `work/designs/open/agent-skills/specimens/skills/` | Byte copies |
| new `test/unit/skills.test.mjs` | — | See TASKS |
