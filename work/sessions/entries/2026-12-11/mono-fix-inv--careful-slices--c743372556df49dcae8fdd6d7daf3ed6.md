# MONO-FIX-INV careful slices

Owner (2026-12-11): start the careful lint inventory; do not treat "careful" as one finding per hour.

**Decision state:** Owner direction. The assignment selected the careful slices of [MONO-FIX-INV](../../../open/strict-enforcement/mono-fix-inventory/ISSUE.md).

**Worktree:** `change/MONO-FIX-INV-careful` at `/home/dskul/projects/offscreen-rpg-mono-fix-inv-careful`, from `main` `aeb12a5ac`. Not committed.

**Done in this episode:**

- Typecheck: `delete fault.put` in temporal-payloads converter test. `pnpm --filter @offscreen/temporal-payloads typecheck` PASS.
- Lint workspaces cleared (`eslint . --max-warnings 0` PASS): observability, admin, authn-web, text-versioning.
- Architecture: `isOwnerRefusal` moved to `@offscreen/web-http` (WH-23; AW-22 rewritten). Feature packages no longer import `@offscreen/authn-web`. web-http tests 19/19 PASS; authn-web tests 54 PASS.
- Architecture: `infra/verification` and `infra/development` are workspaces; tools/verification and apps/web e2e import them by package name. A `pnpm lint:deps` cruise of this branch reported none of the recorded 13 `web-peer-isolation` / `no-cross-package-relative` errors. The cruise also reported many `no-unresolvable` hits because a full `pnpm build` is blocked by a pre-existing `document-collections` `tsc` failure (`ContentRow` / `MetadataRow`).
- Worker and content-packages source edits are in the tree (non-null Redis config, scripted-module typing, Zod `error`, `String()` in templates) but those workspaces are not marked clear: lint still needs their `dist` and story-play types.

**Not done:** remaining careful lint workspaces (story-play 1750, document-collections 485, apps/web, …), Knip, worker/content-packages proof after a green build.

**Next:** keep clearing small careful workspaces; do not wait on document-collections unless a slice needs its `dist`.
