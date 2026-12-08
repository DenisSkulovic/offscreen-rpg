# DEV-02A | Retire obsolete ESLint package restrictions

Compact direct Change, commissioned by the owner on 2026-12-08. **Done at source scope.** Candidate `bbcff4158d72b9ba1013dc60f1eb5b8eab1b1e15` independently accepted by ChatGPT on 2026-12-08. Squash-joined to `main` from `change/DEV-02A-eslint-retirement` after refresh on `main` `1bf1daf83`.

## Outcome

Removed retired workspace package identities from `eslint.config.mjs` restriction lists, regex alternatives, `storyInterfacePaths`, and the `no-client-server-reach` diagnostic wording. Active package boundaries, Node builtins, schema paths, workflow roots, and financial-authority-related restrictions preserved.

## Evidence

| Check | Result |
| --- | --- |
| Five retired identities absent from package.json manifests | PASS (coordinator receipt on branch) |
| `eslint.config.mjs` import | PASS |
| ESLint `--print-config` samples (API, story-play, web, design-system) | PASS |
| `pnpm lint:web` | PASS |

## Changed paths

- `eslint.config.mjs`

NOT RUN: dependency-cruiser edits, application source changes, full CI.