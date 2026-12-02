# Web: Next.js player interface

**Next E1 source accepted at bounded scope 2026-11-30 (`ab4cff1c6`); native qualification deferred, C2 open ([known gaps](../../docs/technical/platform/verification-programmes.md#nextjs-foundation-e1-deferred-native-qualification)):** [frontend target](../../docs/technical/client/architecture.md), [owner lifetime](../../docs/technical/client/state-and-server-boundary.md), [deployment](../../docs/technical/platform/deployment-and-compatibility.md). Existing maps below remain dated source descriptions, not proof of guarded v1. The owner-run Next specimen used synthetic sequential loopback bindings and hashed one server.js, not the complete artifact; it did not prove actual browser hydration, concurrent identity, real API or gateway. Final proof must include independent secret-value/private-payload canaries with positive detector control and full artifact identity. Deferred E2–E5 remain separate (application state, design system, experience, operations); do not infer a new commission.

`@offscreen/web` is the player interface of the legacy exploratory application. It owns presentation, forms and interaction with **published server projections**. It is not a second gameplay engine, clock, dice roller or provider-billing authority. Before changing the player experience, read [product UI intent](../../docs/product/experience/README.md); [client and identity](../../docs/technical/platform/identities-and-access.md) owns intended browser/session boundaries.

## Find the owning surface in one hop

**For a selected Cursor Change:** open its own `CHANGE.md`, **one** matching map below, then 2–5 named source symbols. These maps describe the **current code**. TanStack Query, React Hook Form and Play SSE invalidation are in that code (`useStoryLiveUpdates`, shared Query provider). The [selected architecture](../../docs/technical/client/architecture.md) remains the contract for behavior the source has not finished, including F1–F15 human acceptance. Inspected 2026-11-16; the maps are routes to the code, and their presence is not evidence that a flow was run.

| Question / Change family | One first-read map | Only then inspect |
| --- | --- | --- |
| Next page, authenticated initial data, 401/404 | [App Router map](app/README.md) (W02/W07/W15) | One `app/(authenticated)/**/page.tsx` and [`src/server`](src/server/README.md) |
| Query keys, provider, SSR hydration | [Shared Query API](src/shared/api/README.md) (W15/W03) | `query-keys.ts` / Play `HydrationBoundary` |
| Server vs browser transport, version merge | [Server reader map](src/server/README.md) / [browser transport](src/lib/README.md) (W02/W03/W15) | `src/server/*` or `story-transport.ts`, not both by habit |
| Play command, polling, campaign, history/settings | [Play owner map](src/features/play/README.md) (W03/W04/W05/W06/W07/W11/W17) | `view.tsx`/target symbol, then Nest route if needed |
| Draft creation, opening, Start, list pagination | [Stories owner map](src/features/stories/README.md) (W08/W09/W10) | `draft-editor.tsx` / `opening-preview.tsx` |
| Chamber inspector and QA | [Chamber owner map](src/features/developer-tools/chamber/README.md) (CH01–CH16; CH11 UI after W15; W12 superseded) | `use-chamber-play.ts` and conditional Nest bootstrap |
| Connected real browser/DB evidence | [Test source map](../../tools/api-integration/test/README.md) (W14/W19) | One test file; integration runner **resets** disposable test DB |
| Local scripts, Turbo, CI, Storybook | [Execution playbook](../../.agents/skills/frontend-engineering/SKILL.md) (W01/W18/W20/W21) | Exact script/manifest; no full app start for pure React tests |

**Fast context test:** If the chosen map plus Change cannot name the input, state owner, output and relevant failure path, **report the missing fact to the planner** rather than starting an unbounded Cursor search.

## Authority and design traps

The server Play route validates `storySnapshotSchema` before rendering `PlayScene`; client commands request server-owned state transitions. Do not show a prepared action as a settled reward, treat an uncertain provider response as permission for another model call, or infer private mechanics from UI text. New interactive states must handle late/stale replies, loading, blocked, failed and uncertain separately.

For development-agent expertise, load [frontend-engineering](../../.agents/skills/frontend-engineering/SKILL.md) or [player-experience-design](../../.agents/skills/player-experience-design/SKILL.md) when the task warrants it; do not preload both for every CSS change.

The package manifest has `dev`, `build`, `start`, `typecheck`, Vitest `test` / `test:watch` / `test:fast` (happy-dom + MSW), plus Storybook `storybook` / `storybook:build` (W18). **Fast local path:** `pnpm test:fast` or `pnpm --filter @offscreen/web test:fast` (Turbo `test:fast` depends on `^build` only — not `@offscreen/web#build`). Avoid `turbo run test --filter=@offscreen/web` for iteration; legacy `test` still depends on same-package production `build`. Provider-free Vitest/RTL/MSW tests prove UI/state races only; they do **not** certify Nest ownership, SSR privacy or exactly-once. **Storybook** (`pnpm --filter @offscreen/web storybook`) is a deterministic engineering-state catalogue under `src/stories/` with MSW + per-story QueryClient isolation — not a visual redesign, Nest substitute or screenshot proof. Browser/integration evidence remains under [tools/api-integration](../../tools/api-integration).

There is no web consumer of the Agent Core package or of any deleted Application package. The Next server and browser call only the Nest API (which in distributed mode calls the private Game Authority); the browser never calls Game Authority, the worker or a provider directly. Where the [client architecture](../../docs/technical/client/architecture.md) selects behavior the code has not yet realized, the architecture page controls the target and this file controls only where the current code lives.

## D08 authenticated fixture (bounded inactive source)

Owner-ratified `eaa59a7a5f9b4115a1289283255fab1fb45142a5`; bounded inactive source accepted 2026-12-02 at `3786ec56b6f54bed48a22947154a4a9d0861aa51` ([acceptance](../../work/designs/archive/authenticated-api-web-integration/ACCEPTANCE.md)), native qualification and activation NOT RUN. Only explicit owned dev-slot activation permits three literal renewed API paths and private proof page; existing profiles, owner shell, legacy routes and release unchanged. Exact bounded reader/client and owner retirement from [client contract](../../docs/technical/client/state-and-server-boundary.md#d08-private-fixture-client); no redirect following, fallback, private render before owner gate or replacement tag adoption. No product UI or extra auth authority. [Native proof](../../docs/technical/platform/verification-programmes.md#d08-authenticated-application-integration-e1) includes actual profile/route/SSR/C2 and two-account contrasts, not inferred from source.
