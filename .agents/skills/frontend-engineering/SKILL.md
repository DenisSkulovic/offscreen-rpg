---
name: frontend-engineering
description: "Use when writing or reviewing React and Next.js App Router code: server and client boundaries, state, effects, async races, accessibility and UI verification. Not for a screen's visual style (ui-art-direction), nor for deciding what a screen shows."
metadata:
  part: web
---

# React / Next.js frontend engineering

**Trigger:** A real feature of the web application or a high-risk React/Next.js diff, especially state of a page, a saved choice, a pending answer, historical data, forms, accessibility or rendering performance. Settle _what the user should experience_ separately, with the skill for what a screen shows, under [What to load](../../project/PROJECT.md#what-to-load). This skill is about building that experience correctly.

**For an area-wide React/Next.js redesign:** start from [design practice](../../rules/design.md), define the intended render/state/data/auth/accessibility/testing architecture before scoring existing components, and audit source against that target. Keep visual art direction as a separate but compatible design track. For a narrow bug, use the current technical contract directly.

**Implementation default:** a selected issue already carries the architecture decision and source-adjacent README route. Read **those two first** and open a professional manual **only if a real source or contract discrepancy demands independent judgment**. The designer reviews upstream. Do not repeat the design review for each feature edit.

## Read narrowly

Open the affected product/technical heading, then route through the route file, the screen's web package ([app and packages](../../stacks/web/next-app.md)) and the corresponding transport/API contract. Conventions for that code: [stack web](../../stacks/web/stack-web.md), [web data](../../stacks/web/web-data.md) and [web interface](../../stacks/web/web-interface.md). Read the installed framework versions; Next ships its matching documentation in `node_modules/next/dist/docs/` of the application. Consult source knowledge in `.agents/README.md`; first-party details: [React effects](https://react.dev/learn/you-might-not-need-an-effect), [state snapshots](https://react.dev/learn/state-as-a-snapshot), [Next.js Server/Client](https://nextjs.org/docs/app/getting-started/server-and-client-components), [Vercel interface guidelines](https://vercel.com/design/guidelines), [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/).

## Professional decision reference (select, don't preload)

For a consequential state/fetch/async design or review, read the relevant section of [frontend state and asynchronous correctness](../../knowledge/frontend-state-and-async.md). For broader feature/module architecture (layering, boundaries, server versus browser owner), consult [architecture decision space](../../knowledge/architecture-decision-space.md). Name **at least one credible alternative** and which identity/lifetime/usage facts favor the chosen approach. If the change primarily affects browser/API semantics (status, retries, pagination, caching), consult [API and network contracts](../../knowledge/api-and-network-contracts.md) instead; for session/privacy changes use [security and trust](../../knowledge/security-and-trust.md). A developer need not load all four manuals. On a small existing-component fix, the manual may be unnecessary. Do not turn this into a mandatory 15-KB context load for each JSX edit.

## Diagnostic lenses

- **Client vs server:** Keep secrets, owner checks and data access server-side. A `'use client'` module pulls its imports into the client graph. Browser state is presentation, not authoritative state.
- **State:** Derive display-only values in render rather than synchronizing redundant state with Effects. Respect state snapshots and immutable updates; use stable keys to preserve/reset the _intended_ component identity.
- **Async correctness:** A late response, duplicate click, route change or stale revision must not overwrite a newer authoritative snapshot. Prefer the shared HTTP package of the web, TanStack Query cancellation and server revision fences ([web data](../../stacks/web/web-data.md)). Cleanup subscriptions/listeners; use cancellation or result identity checks for concurrent fetches.
- **UI states:** Model unavailable, loading, pending, blocked, failed, uncertain and completed distinctly. Do not fake success while generation is pending, make refresh re-dispatch a paid call, or enable a choice that server policy has held. Show actionable recovery.
- **Interaction:** Native labels, controls, keyboard, focus visibility/restoration, scroll, touch target and reduced motion. Test long paragraphs, narrow phone widths, empty and large lists and rapidly changing statuses.
- **Performance:** First inspect measured rerender/data-fetch behavior, then memoize where useful. Don't add cache layers or client hydration for speculative speed. Keep expensive lists virtualized only when representative sizes justify it.

## Design and review output

Give: `component/route owner | server/client data flow | state transition sketch | race/failure case | UI/a11y acceptance | narrow test + visual inspection`. The implementation issue should name the smallest relevant components and avoid rewriting entire pages without a spec. Do not claim accessibility or visual quality from TypeScript compilation alone.

**Practical acceptance example:** a customer cancels an order; the UI disables duplicates and shows accepted pending state; a stale earlier response cannot replace a newer state of the order; a real uncertain-provider state offers no fabricated retry. Test both normal response ordering and reversed resolution order. Distinguish intended UI projection from runtime state/permission.
