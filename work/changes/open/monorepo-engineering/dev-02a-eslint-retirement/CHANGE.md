# DEV-02A | Retire obsolete ESLint package restrictions

Compact direct Change, commissioned by the owner on 2026-12-08. **Implemented — acceptance pending** (branch pushed for ChatGPT review; not merged to `main`).

## Outcome

Remove retired workspace package identities from `eslint.config.mjs` restriction lists, regex alternatives, `storyInterfacePaths`, and the `no-client-server-reach` diagnostic wording. Preserve active package boundaries, Node builtins, schema paths, workflow roots, and financial-authority-related restrictions.

## Baseline

| Ref | SHA |
| --- | --- |
| Integration target | `main` `86e9ec1f4f268859ff65c2686f487e064338e21d` (post DEV-01 join) |
| Branch | `change/DEV-02A-eslint-retirement` |

## Scope

- `eslint.config.mjs` only, plus this packet.

## Exclusions

No dependency-cruiser edits, no application source changes, no dependency installs, no lint-debt fixes.

## Proof (recorded on branch before push)

See commit message Evidence block and coordinator receipt.