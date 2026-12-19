# WEB-CRAFT-01 | Tailwind source and conventions

2026-12-07, Europe/Vilnius. Owner commissioned a compact direct frontend craftsmanship Change. Ordinary construction stays paused. Technology selection stays closed.

**Owner direction:** register the missing Story Workbench Tailwind source; adopt design-system controls only if P5 prerequisites are met; keep the thin Next.js story route; make the seven web conventions explicit in `stack-web.md`; do not join `main` before independent review.

**Decision state:** Agreed for the registration and the convention edit. P5 adoption remains Deferred. UI-D01 on `origin/main` `eca77533e2bd458b2e780db237a5b59b4d68d7c3` still records P1–P4 partial/open, so PremiseField, ReferencePicker and other consumer migrations were not started.

**Action:** branch `change/web-craft-01-frontend-conventions` in `/home/dskul/projects/offscreen-rpg-web-craft-01`. Primary checkout stayed on local `main`. `change/w6-10-workbench` does not own `globals.css`. PostCSS compile: with the new `@source`, `.max-w-5xl` and `.md\:grid-cols-2` are emitted; without it, both are absent. Prettier check PASS on the three edited source/convention files. Feature tests, ESLint, typecheck, browser and full build NOT RUN. Packet: [WEB-CRAFT-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--web-craft-01/ISSUE.md).

**Next handoff:** independent focused review of this branch against `origin/main`. Do not treat landed E2 source as qualification, and do not start P5 while P1–P4 acceptance is open.
