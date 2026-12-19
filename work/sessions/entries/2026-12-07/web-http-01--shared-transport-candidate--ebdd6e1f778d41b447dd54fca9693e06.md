# WEB-HTTP-01 | Shared transport candidate

2026-12-07, Europe/Vilnius. Owner commissioned the compact direct Change that converges the four frontend HTTP transports into one small native Fetch package.

> Implement the owner-selected convergence of the four existing frontend HTTP transport implementations into one small shared native Fetch implementation. Publish the completed candidate for independent focused review before joining main.

Decision state: Owner direction. The planner's selected architecture was implemented and was not reopened. No join to `main`.

`@offscreen/web-http` owns request execution, headers, deadlines, cancellation through body consumption, JSON decoding and structured errors. Features keep endpoints, schemas, TanStack Query, cache, retry and financial interpretation. A result is acknowledged only when the expected HTTP status and the caller schema both match. A failed paid response is not proof the command was never admitted. Definitive refusal requires the existing code with its canonical status. Server cookies travel only through `@offscreen/web-http/server`.

Excluded: backend contract changes, AuthN `/api/me`, Better Auth, the Workbench capabilities gate, SSE, and a new client framework. Axios, Ky, ofetch and an API generator were not introduced.

Branch `change/web-http-01-shared-transport` from `c0cb526245618ad8d4ec00af9dca0a3abedb0af1`, worktree `/home/dskul/projects/offscreen-rpg-web-http-01`. Record: [CHANGE.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--web-http-01/ISSUE.md). Focused package, feature, dependency and web-lint checks passed, as recorded there. Next production build NOT RUN. Construction ran in one Grok 4.7 context; the Cursor budget policy prefers Composer 2.5 Standard.

WEB-CRAFT-02 also edits `use-command.ts`, `now-screen.test.tsx`, `new-story-screen.tsx` and `stack-web.md` and is not on `main`. This candidate keeps that branch's paid-mutation reconnect behavior. App routes owned there were not edited. A later join must keep both changes.

Next handoff: independent focused review of this candidate. Do not join `main` before that review. The acceptance lead still needs a real Next production build if the package boundary is not otherwise established.
