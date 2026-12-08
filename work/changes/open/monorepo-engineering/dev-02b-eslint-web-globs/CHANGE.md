# DEV-02B | Simplify ESLint frontend package coverage

Compact direct Change, commissioned by the owner on 2026-12-08. **Implemented — acceptance pending** (branch pushed for ChatGPT review; not merged to `main`).

## Outcome

Replace per-package `packages/web/*` globs in the React Hooks / TanStack Query block and the browser `webClientServerPatterns` restriction block with single wildcard patterns so new web packages (for example `document-viewer` and `http`) inherit the same rules without listing each package. Preserve `apps/web` patterns, rule severities, design-system stricter block, and `packages/web/*/src/server/**` exemption.

## Baseline

| Ref | SHA |
| --- | --- |
| Integration target | `main` `3aa368fa7` (post DEV-02A join) |
| Branch | `change/DEV-02B-eslint-web-globs` |

## Scope

- `eslint.config.mjs` only, plus this packet.

## Exclusions

No rule severity changes, no forbidden-import set changes, no custom AST logic, no dependencies, no application source edits, no lint-debt suppression.

## Proof (recorded before push)

| Check | Result |
| --- | --- |
| `--print-config` `document-viewer` | React Hooks `error`; `no-restricted-imports` 15 patterns (browser block) |
| `--print-config` `http/src/request.ts` | React Hooks + 15 browser patterns |
| `--print-config` `http/src/server/index.ts` | Server subtree: 1 pattern (not browser client-server block) |
| `--print-config` `design-system/button.tsx` | 16 patterns including neutral-leaf stricter regex |
| `--print-config` `story-play-web/now-screen.tsx` | React Hooks + 15 browser patterns |
| `pnpm lint:web` | PASS (exit 0) |