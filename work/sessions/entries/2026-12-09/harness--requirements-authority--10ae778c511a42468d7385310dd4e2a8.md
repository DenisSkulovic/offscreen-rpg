# Requirements authority law

**When:** 2026-12-09, owner message in the Cursor session that opened this entry. Identity `10ae778c511a42468d7385310dd4e2a8`.

**Owner input:** The owner had ChatGPT review the coding-agent rules and then ordered this session to implement that correction, not to send it to Claude Code. The owner's reason, kept in substance: requirements are the only source of truth; code is an artifact, like a microwave versus its factory specification, and like `/dist` versus `/src`. There are two legitimate changes: evolve the requirements first and then the code, or correct or simplify the code because it does not match requirements that stay valid. A third case, code changed and the specification forgotten, is an engineering failure. Agents must be bound to read and edit requirements first. The owner accepted ChatGPT's refinement that incidental structure, such as a React component count, is not itself a requirement.

**Decision state:** Owner direction to implement the instruction correction on its own branch and not join `main` yet. The law is written into the instruction owners on `change/req-auth-01-requirements-authority`. It is not landed policy until that branch joins.

**Not done:** independent review of the candidate; fresh-session activation in Claude Code, Cursor, Codex and a delegated worker; any package requirements remediation; any new mechanical gate.

**Next handoff:** Review the candidate diff against `AGENTS.md` and the closed loopholes. Do not treat this entry as the law. The law's owner is `AGENTS.md`.
