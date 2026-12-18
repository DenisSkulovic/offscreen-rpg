# MONO-FIX-INV careful slices, continued

**Date:** 2026-12-11
**Scope:** mono-fix-inv
**Episode:** careful-continue

## Owner input and rationale

Continue the careful lint inventory, “decisively but responsibly.” Goal is not zero findings. Goal is to resolve them legitimately, high quality, no dirty workarounds. No silencing.

## Decision state

- **Owner direction:** continue MONO-FIX-INV careful slices on `change/MONO-FIX-INV-careful`.
- **Agreed (this episode, from earlier owner decisions):** experimental Node 24 APIs are a linter-configuration decision, not an inline disable. Correctness-boundary rules cannot be silenced (`!`, `any`, `eslint-disable` of those rules).
- **Open:** merge of this branch needs tooling authorization for `eslint.config.mjs` (`allowExperimental`, `module.register` deprecation allow) and the `pnpm-workspace.yaml` packages glob (infra workspaces).

## Engineering substance

Worktree `/home/dskul/projects/offscreen-rpg-mono-fix-inv-careful` fast-forwarded onto `main` `bdeda8b65` (MONO-04A). Uncommitted.

Proven lint 0 this episode: `@offscreen/agents`, `@offscreen/content-packages`, `@offscreen/worker`. Previously proven and re-checked: observability, admin, authn-web, text-versioning.

Legitimate fixes, not disables:

- Worker: Redis config checked instead of `!`; scripted module typed as `unknown` then wrapped as `WireScript` that requires a `Response`; one-role map instead of a tautological switch.
- Content packages: Zod v4 `error` instead of deprecated `message`; numbers in error strings via `String(...)`.
- Document collections: `ContentRow`/`MetadataRow` are type aliases so drizzle `execute<T extends Record<string, unknown>>` accepts them. Unblocked the worker/content-packages build (`turbo build` of those graphs PASS).
- Agents: `jsonText` tells the truth about `JSON.stringify`; missing indexed values and optional filesystem/tools are guarded; `as T` was not replaced with `!` (`non-nullable-type-assertion-style` would have auto-fixed the wrong way).
- ESLint: `allowExperimental` lives on the Node plugin configs that already load plugin `n`. A global rule object without the plugin broke `@offscreen/authn-web`.

## Actions and evidence

- `pnpm --filter @offscreen/agents lint` PASS; `test` 99/99 PASS.
- `pnpm --filter @offscreen/content-packages lint` PASS; `test` 29/29 PASS.
- `pnpm --filter @offscreen/worker lint` PASS; `test` 53 pass, 1 skip, 1 todo.
- Observability 31/31, text-versioning 18/18, admin 34/34, authn-web 54 pass, web-http 19/19, temporal-payloads typecheck PASS.
- `pnpm check:structure` FAIL (expected): `eslint.config.mjs` and `pnpm-workspace.yaml packages` changed without a tooling-issue `--allow-control-change`.

## Next handoff

Do not commit unless asked. Do not add `eslint-disable` for correctness-boundary rules. Remaining large careful workspaces: domain story-play (~1798), document-collections (~469), apps/web (~128), stories (110). Do not `String()`-wrap the ~288 number-in-template findings as a mass edit without an owner decision on `restrict-template-expressions` `allowNumber`. Merge needs `--allow-control-change` for the eslint and workspace glob edits.
