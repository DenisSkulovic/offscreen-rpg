# WEB-CRAFT-02 | Launch selection, host imports and command networking

2026-12-07, Europe/Vilnius. Owner commissioned a compact direct frontend correction on top of the construction freeze. Ordinary Wave VI and design-system work stays with its current owners.

**Owner direction:** make the new-story selection readable without changing its rules; use the existing `@/*` host alias for deep route imports of `apps/web/src/server`; set `networkMode: 'always'` and `retry: false` on the Story Play submit and status-check mutations; record those conventions in the existing `stack-web.md` sections. Do not join `main` before an independent focused review. Do not change OwnerScope, recovery storage, SSE, polling, query ordering, transport, money or authorization.

**Decision state:** Agreed for this correction. WEB-CRAFT-01 remains the landed conventions Change. W6-09 does not currently differ on the edited sources and has no selected task; its future write set still includes those files.

**Action:** branch `change/web-craft-02-frontend-craft` from `main` `c333f679e` in `/home/dskul/projects/offscreen-rpg-web-craft-02`. Stories tests 27/27 PASS. Story Play tests 38/38 PASS, including an offline submission that is not replayed when connectivity returns, and a status check that runs only from the player's click. Package typechecks PASS. Host `tsc` still fails in unchanged Story Workbench event code. Packet: [WEB-CRAFT-02](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--web-craft-02/ISSUE.md).

**Next handoff:** independent focused review of this branch against `main`. Do not start a second edit of `new-story-screen.tsx` or `use-command.ts` on `change/w6-09-first-story-web` until this revision is merged there.
