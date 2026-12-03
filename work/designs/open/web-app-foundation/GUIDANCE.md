# WEB-D01 | Next.js guidance carried over

**Binding laws now live in [architecture boundaries](../../../../.agents/rules/architecture-boundaries.md) (owner 2026-12-03); where this file differs, the rule wins. This dossier keeps rationale, sketches and references.** **Standing:** advisory input distilled from [what_does_a_nextjs_app_look_inside_1.md](../../../../docs/Denis_stuff_dont_delete/what_does_a_nextjs_app_look_inside_1.md). Not ratified. Illustrative, not an audit of `apps/web`. Cross-cutting rules, lifecycle ownership, probes and sizing: [APP-AND-MONOREPO-GUIDANCE](../../../undertakings/open/human-ownership-renewal/APP-AND-MONOREPO-GUIDANCE.md). Parent: [README](README.md).

## What a lean production Next.js app contains

```text
apps/web/
  public/                 static assets
  src/                    (this repo currently keeps app/ at the app root; decide)
    app/                  routing tree: layout.tsx, page.tsx, error.tsx, not-found.tsx,
                          (authenticated)/ protected route group with its own layout,
                          api/health/route.ts operational endpoint
    components/           app-specific shell components only
    providers/            global React providers
    server/               server-side composition
    config/               application configuration
  proxy.ts                request interception
  instrumentation.ts      runtime instrumentation
  tests/                  app integration and E2E
  next.config.ts, tsconfig.json, package.json, Dockerfile
```

**Deliberately absent:** business rules and database repositories; large feature implementations; a general-purpose component library; AI orchestration; billing calculations; domain state machines; a homemade Kubernetes lifecycle framework.

## Route versus screen

A **route** is URL, route params, rendering policy, metadata and access boundary: it belongs to the app. A **screen** is the editor, components, forms, interactions, feature state and data loading: it belongs to a feature package. The page file only mounts the screen.

```tsx
// apps/web/.../library/[documentId]/page.tsx
import { DocumentScreen } from '@offscreen/library-feature';
export default async function Page({ params }: { params: Promise<{ documentId: string }> }) {
  const { documentId } = await params;
  return <DocumentScreen documentId={documentId} />;
}
```

A feature package may hold hundreds or thousands of lines (screens, components such as document-list/editor/version-history, hooks, state, api client) behind one `index.ts`. Routes then become short readable entry points. Framework-specific configuration (layouts, route handlers, metadata) stays in the app. Next.js supports importing and transpiling local monorepo packages.

## Frontend inside domain packages?

Keep presentation separate from core business entities and transactions. Features sit beside domain packages (`packages/features/library`) or inside a per-domain `web` folder; both work. Do not split into four packages preemptively. The browser must not import server-only code through a barrel export (see cross-cutting guidance).

## Lifecycle for the web pod

Next.js already implements server start and graceful termination; you generally do **not** need a custom server to run it in Kubernetes. Kubernetes handles scheduling, restarts, rollouts and SIGTERM; the app constructs its own connections and registers nothing it does not need. Health endpoints belong in the app (live / ready); readiness failure removes the pod from Service traffic.

## Decisions this guidance leaves to the design

Whether the repo's current `app/` layout moves under `src/`; which feature packages exist at foundation time (none: routes and screens arrive with features); how the web app reaches the API (explicit contracts, see [API guidance](../api-app-foundation/GUIDANCE.md)); whether a shared runtime/health package is justified by actual duplication across three apps (not preemptively).

## Appendix: further detail retained from the source

- **Feature package layout (illustrative):** `packages/features/library/{src/{screens/{library,document,document-editor,document-history,document-create}-screen.tsx, components/{document-list,document-editor,version-history}/, hooks/, state/, api/, index.ts}, tests/, package.json, tsconfig.json}`; matching app routes `library/page.tsx`, `new/page.tsx`, `[documentId]/{page,edit/page,history/page}.tsx`.
- **Reference points:** Nx recommends thin app shells (entry points, configuration, feature composition) with implementation in domain libraries; Turborepo recommends apps at the terminal ends of the dependency graph. Dub keeps substantial implementation inside its Next.js app, so there is no single enterprise standard.
- **Web's role in the request flow:** the web app calls the API (explicit contracts); the API starts workflows; the web app owns no domain, AI orchestration or billing logic.
- **Proposed code share:** ~15% app / 85% packages by handwritten code (judgment, not a rule). Many short route files are healthy; the app is small in responsibility, not file count.
