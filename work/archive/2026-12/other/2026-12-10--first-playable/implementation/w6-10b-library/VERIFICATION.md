# W6-10b | Proof

All NOT RUN at planning.

- Native gates use a disposable PostgreSQL 18 (`DB_TEST_ADMIN_URL`). Unset means NOT RUN.
- The component tests use Vitest, Testing Library and MSW.

| Gate                           | Before | Content                                                                                                                                                                                                         |
| ------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G01 source                     | Join   | `@offscreen/document-collections`, `@offscreen/api`, `@offscreen/document-viewer`, `@offscreen/library-web`: build, typecheck, lint (the viewer has no fetch, session or query import) and unit/component tests |
| G02 native (T05) and component | Join   | The cases below                                                                                                                                                                                                 |
| P-06 browser, P-07 volume      | W6-11  | PLIB §9                                                                                                                                                                                                         |

## G02 cases

Case IDs follow PLIB §9.

**P-01 catalogue authority:**

- Owner, named, revoked, retired, managed and foreign ids: no unauthorized title, count or preview.
- Public scope is refused.
- Every listed item adopts (parity).

**P-02 races:**

- A source revoke or retire racing a launch has one acquisition order. Joint with W6-06 T0 at W6-11 when the launch path is joined; the catalogue half runs here.

**P-04 archive identity:**

- v1 then v2.
- An unchanged version carried across editions.
- Rename, remove and restore.
- An exact version at the selected edition.
- The foundation and authored opening are visible.
- A missing or corrupt body is unavailable, with no latest fallback.

**P-05 archive authority:**

- A read-only member is allowed.
- A revoked member, non-member, cross-story document, raw collection, adopted pin, or working/scratch/draft/receipt request is concealed.
- The archive is unset or the deployment is mismatched: 404 or boot refusal.

**P-07 ranges:**

- An 8 MiB Unicode document.
- An astral pair at a range boundary.
- Exact end and continuation.
- Malformed cursors and limits are refused.

**P-08 viewer:** the malicious Markdown payloads are inert, with no network request; keyboard focus and loading/error states.
