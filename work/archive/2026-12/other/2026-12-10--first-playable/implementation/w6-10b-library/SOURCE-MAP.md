# W6-10b | Source map

Verified 2026-12-06:

- `implementation/domain-wave-v` `26a3e2d2f`: Collections.
- `main` `9ec1a05f4`: apps and web.

Story Play archive reads and Collections `listDocumentsAt`/`readDocumentAt` are WVW-08 (T05, T05a) planned postconditions, re-verified at dispatch.

| Anchor                                                                                                                                      | Verified fact                                                                                                 | Planned delta                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `document-collections/src/adoption/require-adoptable-edition.ts:26–40`                                                                      | Locks the root; refuses non-`ordinary`, retired or no-grant roots as `NOT_AVAILABLE`; then checks the edition | The eligibility predicate is extracted for parity (T01) |
| `document-collections/src/editions/read.ts:42` `authorizeRead`; `:141` `listDocuments`; `:195` `readDocument`; `:266` `listDocumentHistory` | Ordinary reads refuse managed roots                                                                           | The catalogue preview uses them (T03)                   |
| `document-collections/src/index.ts:9–18`                                                                                                    | Exports the edition reads and `requireAdoptableEdition`; no catalogue list                                    | Adds `listCollections` (T01)                            |
| `apps/api/src/config/env.schema.ts:18–40`                                                                                                   | No deployment or archive keys                                                                                 | T03                                                     |
| `apps/web/app/(authenticated)/`                                                                                                             | `account` only                                                                                                | Adds `stories/[storyId]/archive` (T04)                  |
| `packages/web/`                                                                                                                             | `authn`, `design-system`                                                                                      | Adds `document-viewer` and `library`                    |

## Gaps

Flagged for readiness review.

- **G1 One deployment enum — resolved.** `offscreenDeploymentSchema` is owned by `packages/domain/story-play/src/deployment.ts` and landed by T03 (`@offscreen/config` holds TypeScript configuration only). W6-10 T01 extends it with `DEV_INSPECTORS`; it is separate from `DEPLOYMENT_ENVIRONMENT`.
- **G2 Viewer placement — confirmed.** `packages/web/document-viewer` is the lower-level package both web packages legitimately depend on (architecture boundaries, web family); it is not product-neutral enough for the design system.
