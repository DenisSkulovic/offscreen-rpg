# AGF-03 | Source map

Observed at `main` `083c20c13`. Rows marked *(AGF-02)* are that Change's planned postconditions.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/agents/package.json` | No `yaml` dependency | Add `"yaml": "2.9.1"` to `dependencies` (custodian, with lockfile) |
| `pnpm-lock.yaml` | `yaml@2.9.1` resolved (package entry at line 5557, snapshot at line 10973) and `yaml@2.8.2` elsewhere; no Agents importer for `yaml` | Importer entry only |
| `src/composition/index.ts` *(AGF-02)* | `./composition` barrel | Add named exports `prepareSkillBundle`, `createDirectorySkillSource`, `skillTools` |
| `src/tools/local-tool.ts` *(AGF-02)* | `bindLocalTool` | Consumed, not edited |
| new `src/skills/parse.ts` | — | Frontmatter boundary, fatal UTF-8 and the `yaml` AST profile (SKL §4) |
| new `src/skills/bundle.ts` | — | `prepareSkillBundle`, resource profile, ceilings, digest (SKL §5) |
| new `src/skills/source.ts` | — | Directory adapter: bounded enumeration; refuses symlinks, special files and hard-link aliases; path in, `{path, bytes}[]` out |
| new `src/skills/activation.ts` | — | `load_skill` and `read_skill_resource` trusted bindings (SKL §6). Pending/active reservation. Already loaded = known successful no-op. Unknown ref or unavailable digest = `recoverable` `not-available`. |
| new `test/fixtures/skills/{evidence-review,scoped-revision}/**` | Specimens exist under `work/designs/open/agent-skills/specimens/skills/` | Byte copies |
| new `test/unit/skills.test.mjs` | — | See TASKS |
