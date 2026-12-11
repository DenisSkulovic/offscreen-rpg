# DEV-02C | Remove redundant ESLint web restriction blocks

Compact direct Change, commissioned by the owner on 2026-12-08. **Done at source scope.** Candidate `a433cf550c2aa72300c9cd250ee287959c4ecef3` independently accepted by ChatGPT on 2026-12-08. Squash-joined to `main` at `c8bb014b43d36b7864efdef11d123defe333a0db` (candidate a433cf550).

## Outcome

Remove two duplicate `no-restricted-imports` blocks in `eslint.config.mjs` that repeated restrictions already applied by earlier `apps/web/**` and browser-graph blocks. Preserve the generic browser block, Next.js plugin block, design-system stricter block, custom AST plugin and `webProductionIgnores`.

## Baseline

| Ref                | SHA                                    |
| ------------------ | -------------------------------------- |
| Integration target | `main` `bbcfb8333` (post DEV-02B join) |
| Branch             | `change/DEV-02C-eslint-dedup`          |

## Proof

| Check                                                                                                        | Result                                           |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| ESLint `--print-config` (app route, app `src/config`, server, test, story-play screen, design-system button) | PASS — selected rule keys identical before/after |
| `pnpm lint:web`                                                                                              | PASS (recorded on branch)                        |
| `prettier --check eslint.config.mjs`                                                                         | PASS (recorded on branch)                        |

## Changed paths

- `eslint.config.mjs`

NOT RUN: dependency-cruiser edits, application source changes, full CI.
