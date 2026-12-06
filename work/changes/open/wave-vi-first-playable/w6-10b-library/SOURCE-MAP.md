# W6-10b | Source map

Verified 2026-12-06:
- `implementation/domain-wave-v` `26a3e2d2f`: Collections.
- `main` `9ec1a05f4`: apps and web.

Story Play archive reads and Collections `listDocumentsAt`/`readDocumentAt` are WVW-08 (T05, T05a) planned postconditions, re-verified at dispatch.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `document-collections/src/adoption/require-adoptable-edition.ts:26–40` | Locks the root; refuses non-`ordinary`, retired or no-grant roots as `NOT_AVAILABLE`; then checks the edition | The eligibility predicate is extracted for parity (T01) |
| `document-collections/src/editions/read.ts:42` `authorizeRead`; `:141` `listDocuments`; `:195` `readDocument`; `:266` `listDocumentHistory` | Ordinary reads refuse managed roots | The catalogue preview uses them (T03) |
| `document-collections/src/index.ts:9–18` | Exports the edition reads and `requireAdoptableEdition`; no catalogue list | Adds `listCollections` (T01) |
| `apps/api/src/config/env.schema.ts:18–40` | No deployment or archive keys | T03 |
| `apps/web/app/(authenticated)/` | `account` only | Adds `stories/[storyId]/archive` (T04) |
| `packages/web/` | `authn`, `design-system` | Adds `document-viewer` and `library` |

## Gaps

Flagged for readiness review.

- **G1 One deployment enum.** PLIB (`OFFSCREEN_STORY_ARCHIVE`) and DWB (`DEV_INSPECTORS`) each require an `OFFSCREEN_DEPLOYMENT` allowlist, and no design names a single owner of that key. W6-10 T01 defines it in `@offscreen/story-play/inspection`, and T03 composes it. If the deployment identity belongs to platform configuration, the readiness reviewer names that owner.
- **G2 Viewer placement.** PLIB allows the design system "only if it remains product-neutral" or a lower-level package after architecture review. This packet follows the PLIB footprint (`packages/web/document-viewer`). The architecture review at readiness confirms it.
