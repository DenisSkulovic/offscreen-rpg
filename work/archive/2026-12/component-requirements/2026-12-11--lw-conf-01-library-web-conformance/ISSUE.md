# LW-CONF-01 | The library screen meets its requirement set

**Type:** Improvement (maintenance against the baseline)
**State:** Done, 2026-12-11. Squash-merged to `main`.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): align the web packages' code to their sets.

## Requirements

Judged against the [library-web set](../../../../../packages/web/library/REQUIREMENTS.md), LW-1 to LW-20, whose statements are unchanged; only `(not built…)` markers changed, LW-5's reason was reworded and LW-8 is marked unverified.

## Result

| Statement        | Change                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LW-2, LW-7, LW-8 | The address is the only owner of the selection (`publication`, `document`, `version`, and `start` for a document part). Documents, versions and parts are real links; a plain click adds a history entry with `pushState`. The server redirects a bare address to the latest publication; if that read fails, the browser resolves it and replaces the address. The component-state copy and the `replaceState` mirror are gone. |
| LW-5             | Markdown or plain text by the version's media type from the document pages already read (`text/markdown`, parameters ignored), not by the `.md` file name. Partial: see Not built.                                                                                                                                                                                                                                               |
| LW-10            | `loadArchive` (`@offscreen/library-web/server`) reads the first view on the server into a query cache; the screen hydrates it with `HydrationBoundary`. A failed server read is left to the browser.                                                                                                                                                                                                                             |
| LW-11, LW-12     | Each region (publications, documents, open document, version history) has its own loading status and its own alert with a retry, including a failed next page; a failed publications read no longer disappears. Safe reads retry once on a transient failure.                                                                                                                                                                    |
| LW-13            | An empty publication and a document with no earlier versions say so.                                                                                                                                                                                                                                                                                                                                                             |
| LW-14            | 400 and 404 are "not available" with a link to the latest publication and no retry; an address naming a document without a publication, or half a document, is not available without a read.                                                                                                                                                                                                                                     |
| LW-16            | Unchanged behavior, now tested: each list reads its first page and the next only on the reader's click.                                                                                                                                                                                                                                                                                                                          |
| LW-17            | One outline (h1 Archive; h2 Documents, the document path, Version history; document headings from h3); current document and version carry `aria-current`; loading is `role="status"`.                                                                                                                                                                                                                                            |
| LW-18            | The publication picker is the design system's Select; links use the `link` token with a visible focus ring; alerts, empty states and buttons are design-system primitives.                                                                                                                                                                                                                                                       |

The 232-line `ArchiveScreen` is now a composition of the address, one reads hook and one component per region. `apps/web`'s archive route calls `loadArchive`, redirects when it names the latest publication, and passes the dehydrated first view.

**Removed:** the duplicated selection state and its `replaceState` effect; the `edition` part of the document query key (the publication already fixes it), so the body no longer waits for the document list; `gcTime: 0` and no-retry on every read (kept only for the latest-publication read); `ArchiveSelection` and `ArchiveScreenProps` from the public entry (no consumer); `components/publication-select.tsx` (folded into the picker); the library's inherited lint suppressions and its `knip-inherited.json` entry.

**Not built:**

- LW-5, partly: the archive document read (`GET /stories/:storyId/archive/:publicationId/documents/:documentId`, Story Play `archiveDocumentSchema`) carries no `mediaType`, so a version outside the loaded document pages renders as plain text. Story Play would need to return the version's `mediaType` there.
- LW-6: no archive read carries a spoiler classification. Story Play would need a per-version classification on the archive list, document and history reads, and the product would need to say where a per-story reveal is kept (LW-20 rules out browser storage).
- LW-17, keyboard operation at 320 CSS pixels: waits for a browser suite.

## Verification

library-web 20 PASS, 2 todo (LW-6; LW-17 at 320 px); typecheck clean; eslint clean on library-web and the archive route (after `next typegen`); `check:structure --prune` PASS. The new spec file first failed to load against the old code (no `src/server` entry). Journey NOT RUN.

## Review

Independent review before merge: one High (server reads used the browser's retry, so a hanging API held a blank page for about 21 s before the browser repeated it) and Mediums (the retry copy retried a 4xx with a broken body; LW-8 proven only against a navigation stand-in; this record overstated). Corrected before merge: server reads make one attempt each, the route has a `loading.tsx`, the retry rule excludes 4xx as stories and story-play do, LW-8 is marked unverified until a browser case for Back and Forward runs. The loading status keeps its label: a `status` role takes no name from its content, and each region is found by name.
