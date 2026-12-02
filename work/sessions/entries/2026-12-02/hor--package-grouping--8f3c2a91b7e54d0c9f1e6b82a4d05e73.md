# HOR-D02 | monorepo package grouping | owner exception 2026-12-02

**Authority:** owner-direct operation on primary `main` checkout; overrides ordinary Change worktree requirement for this assignment only. Not Change acceptance, not HOR-D02 Done, development not resumed.

**Parent main:** `40a4b732e2032a03976bd7ba9b51ebcb77f90142`.

**Action:** `git mv` nineteen flat package trees into `packages/{domain,commerce,platform,foundation}/<leaf>/`; reconcile mechanical repo-relative paths; refresh [packages/README.md](../../../packages/README.md) grouped inventory (28 workspaces + 2 README-only ai candidates).

**Static verification:** no flat package directories remain under `packages/`; 28 unique `package.json` workspace manifests; `packages/foundation/db/migrations` rename-only (no SQL content edits in diff). Commit hooks retained.

**Not run:** pnpm install, builds, typecheck, tests, deployments.

**Follow-up:** demolition breakage and historical `work/` / `evidence/` flat path citations remain open; see [HOR-D02 dossier](../../../designs/open/legacy-source-retirement/README.md#package-grouping-owner-exception-2026-12-02).