# HEALTH-18 | Known advisories in production dependencies are fixed, and new ones are reported

**Type:** Improvement
**State:** Proposed
**Blocked:** no
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Branch:** none yet
**Selected by:** not selected

## Outcome

No production dependency has a known advisory with a fixed version, except those listed with a reason, and a new advisory is reported without anyone looking for it.

## Findings

`pnpm audit --prod` on `e6d02e32c4`, 2026-12-25: 28 advisories, of which 2 critical, 10 high, 10 moderate and 6 low. All have a fixed version. Whether the product reaches the affected code was not assessed.

| Package                       | Installed | Fixed in     | Reached through                                          | Highest  |
| ----------------------------- | --------- | ------------ | -------------------------------------------------------- | -------- |
| `fast-xml-parser`             | 5.2.5     | 5.12.1       | `@aws-sdk/client-s3` in object-storage                   | critical |
| `cross-spawn`                 | 7.0.6     | 7.1.1        | `@mastra/core` in agents                                 | critical |
| `body-parser`, `multer`, `qs` | see lock  | next release | `@nestjs/platform-express` in the API                    | high     |
| `@grpc/grpc-js`               | 1.14.4    | 1.14.5       | `@nestjs/terminus` in the API                            | high     |
| `ws`, `hono`                  | see lock  | next release | `@mastra/core` in agents                                 | high     |
| `parse5`, `yaml`, `esbuild`   | see lock  | next release | `better-auth`, through its optional test and build tools | high     |
| `fast-uri`, `terser`          | see lock  | next release | `@temporalio/worker`, through webpack                    | moderate |
| `semver`                      | 6.3.1     | 6.3.2        | `next`, through styled-jsx                               | moderate |

Nothing in the hooks, CI or GitHub configuration reads advisories.

## Scope

- **In scope:** raise the direct dependency where its new version brings the fix, else a pnpm override with its reason; then one scheduled report of new advisories.
- **Out of scope:** blocking a push or a merge on an advisory, since a new one appears without any change of ours.

## Verification plan

- **Acceptance criteria:** `pnpm audit --prod` lists nothing without a recorded reason; a test advisory reaches the report.
- **Checks:** the suites of the units whose dependencies change, with the end-to-end suite once.
