# @offscreen/document-viewer

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Read-only rendering of one Markdown document, whole or as a range, with sanitized links.

## Entry points

| Entry | Contents |
| --- | --- |
| `@offscreen/document-viewer` | `DocumentViewer` and its props and range types; `MarkdownBody`; `sanitizeMarkdownUrl` |

## Where to start

- `src/document-viewer.tsx`: the viewer and its range display.
- `src/markdown-mode.tsx`: Markdown rendering through `react-markdown`; `sanitizeMarkdownUrl` allows only `https:` URLs and in-page `#` links.

## Not owned here

Fetching documents, server code, the database, authorization, and editing; it depends on no other `@offscreen` package. Capability web packages such as [`@offscreen/library-web`](../library/README.md) supply the text. Boundary law: [the web family](../../../.agents/rules/architecture-boundaries.md#the-web-family--browser-side-packages).

```bash
pnpm --filter @offscreen/document-viewer test
```
