@AGENTS.md
@.agents/project/PROJECT.md

# Claude Code adapter

The imports above are the shared entry and the project page. Use task-scoped skills, not all rules/specs at startup. Skill bodies live in `.agents/skills/`; Claude discovers thin adapters in `.claude/skills/`; if discovery is absent or ambiguous, read the skill in `.agents/skills/` directly and report the native limitation. Investigations are read-only unless implementation is explicitly assigned. For coding-agent setup consult `.agents/HARNESS.md`.

Claude Code model routing and the native agent roster live in [.claude/MODEL-POLICY.md](.claude/MODEL-POLICY.md). That file does not replace `AGENTS.md`. Start a coordinator on Sonnet. Developers and utility agents use the aliases named there. Do not treat a Claude model as the owner of a repository role.
