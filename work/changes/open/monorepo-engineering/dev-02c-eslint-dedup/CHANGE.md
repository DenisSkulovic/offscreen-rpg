# DEV-02C | Remove redundant ESLint web restriction blocks

Compact direct Change, commissioned by the owner on 2026-12-08. **Implemented — acceptance pending** (branch pushed for ChatGPT review; not merged to `main`).

## Outcome

Remove two duplicate `no-restricted-imports` blocks in `eslint.config.mjs` that repeated restrictions already applied by earlier `apps/web/**` and browser-graph blocks. Preserve the generic browser block, Next.js plugin block, design-system stricter block, custom AST plugin and `webProductionIgnores`.

## Baseline

| Ref | SHA |
| --- | --- |
| Integration target | `main` `bbcfb8333` (post DEV-02B join) |
| Branch | `change/DEV-02C-eslint-dedup` |

## Scope

- `eslint.config.mjs` only, plus this packet.

## Proof

| Check | Result |
| --- | --- |
| ESLint `--print-config` (app route, app `src/config`, server, test, story-play screen, design-system button) | PASS — selected rule keys identical before/after |
| `pnpm lint:web` | PASS (recorded on branch) |
| `prettier --check eslint.config.mjs` | PASS (recorded on branch) |

## Changed paths

- `eslint.config.mjs`

NOT RUN: dependency-cruiser edits, application source changes, full CI.