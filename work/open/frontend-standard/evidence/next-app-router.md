# Next.js 16 App Router with a separate backend API

Read 2026-12-24 against Next 16.3.5, React 19.3, TanStack Query 5.107, Zod 4.6.7. "Rule" = `.agents/rules/stack-web.md`. **FACT** = documented, or seen in the repo or the installed source. **JUDGMENT** = mine. I ran no application; the size figures come from the local build output of 2026-12-24.

**Already right, keep:** thin `app/` files over packages; per-page `requireUser()` with `cache()`; the API as the real authority; `proxy.ts` without an auth gate; nonce CSP; `server-only` reads parsed with Zod; `instrumentation.ts` with `onRequestError`; the digest shown as a reference; health probes and a 20 s shutdown; no `NEXT_PUBLIC_` values; standalone output.

## 1. Findings, by value

### 1. Upgrade Next now, and make security updates automatic

- **FACT.** Installed is 16.3.5; latest is 16.5.3. `pnpm audit --prod` fails for `next` with at least 8 advisories (output truncated; other packages not reviewed). I found no audit, Dependabot or Renovate setup in `.github`, `scripts` or the root `package.json`.
- **FACT.** Fixes landed in 16.3.6, 16.3.8, 16.4.1, 16.4.5 and 16.5.2. Several are critical but need features we lack (`use cache`, `ImageResponse`, Server Actions).
- **FACT.** The closest to us is CVE-2026-96889: remote code execution in the image optimizer on glibc Linux, workaround `sharp` >= 0.35.5. We run glibc with `sharp` 0.35.4, and `/_next/image` is served although nothing uses `next/image`.
- **JUDGMENT.** An attacker still needs to get image bytes to an accepted source, so exploitability here is unproven. Upgrade anyway, and set `images: { unoptimized: true }` until `next/image` is used; the installed server then answers 404 there.
- Rule: misses it. Enforce: `pnpm audit --prod` in CI, or Dependabot.
- [Oct 14](https://nextjs.org/blog/nextjs-security-update-october-14-2026) · [December](https://nextjs.org/blog/december-2026-security-release) · [monthly programme](https://nextjs.org/blog/next-security-release-program)

### 2. Send much less JavaScript; Zod is shipped twice

**FACT**, gzip size of first-load JavaScript, from `.next/diagnostics/route-bundle-stats.json`:

| Route                        | gzip kB |
| ---------------------------- | ------- |
| `/`, `/sign-in`              | 442     |
| `/account`                   | 446     |
| `/control`                   | 460     |
| `/account/billing`           | 546     |
| `/home`, `/stories`          | 570     |
| `/stories/[storyId]`         | 578     |
| `/stories/[storyId]/archive` | 604     |

- **FACT.** Two chunks (98 and 96 kB) each hold a full Zod 4.6.7, including translated messages. The second is in CommonJS form and loads on every story and billing route.
- **FACT.** `story-play`, `stories`, `billing`, `storyteller` and `document-collections` export `./schemas` as CommonJS (no `"type": "module"`); `admin` and `authn` are ES modules. Browser code imports from both kinds. That matches the split exactly: Control and Account load one copy.
- **JUDGMENT.** Publishing the browser-facing `./schemas` entries as ES modules should remove about 96 kB per story route. Not tested. Whether the translated messages can also go needs an experiment.
- **FACT.** The largest chunk (186 kB) contains design-system and Base UI code and loads even on `/` and `/_not-found`. The design system has one root barrel and no `sideEffects` field in `package.json`.
- **JUDGMENT, hypothesis.** `error.tsx` and `global-error.tsx` import `Button` from that barrel, which may pull it into every route. Try `"sideEffects": ["**/*.css"]` first, then `experimental.optimizePackageImports: ['@offscreen/design-system']`. Measure each.
- Tool: `next experimental-analyze` on 16.3, `next analyze` from 16.4. `@next/bundle-analyzer` is webpack-only.
- Load heavy, rarely opened UI with `next/dynamic`. One static import anywhere defeats it.
- Rule: misses it. Enforce: a small test reading `firstLoadUncompressedJsBytes` per route against a budget. No new dependency.
- [Bundling guide](https://nextjs.org/docs/app/guides/package-bundling)

### 3. In `error.tsx`, call `retry`, not `reset`

```tsx
// bad: draws the same failed server result again
export default function Error({ reset }) { … onClick={reset} }
// good: fetches the segment again, then clears the error
export default function Error({ error, retry }) { … onClick={retry} }
```

- **FACT.** `retry` is stable since 16.3. In the installed source `reset` only clears the error state; `retry` calls `refresh()` and then `reset()`. Our `error.tsx` and `global-error.tsx` use `reset`.
- **JUDGMENT.** "Try again" therefore cannot recover from a failed server read, such as an API outage, which breaks WEB-30 ("renders the failed segment again"). This comes from the source; I did not reproduce it. Unit tests only check that the button calls its prop.
- Add `app/(authenticated)/error.tsx`. Today one failing page also removes the participant header. An `error.tsx` does not catch errors of the layout beside it.
- For a boundary inside a page, use `catchError` from `next/error` (stable in 16.3). It lets `redirect()` and `notFound()` through; a hand-written boundary may not.
- `digest` is a hash that links the shown reference to the server log; production hides the server error message.
- Rule: says "message + retry" without naming the prop. Enforce: an end-to-end case where the API fails once, then recovers.
- [error.js](https://nextjs.org/docs/app/api-reference/file-conventions/error) · [catchError](https://nextjs.org/docs/app/api-reference/functions/catchError)

### 4. Give every authenticated route a loading state

- **FACT.** A dynamic route is prefetched only down to its nearest `loading.tsx`. With none, a click shows nothing until the server answers. `/stories`, `/stories/new`, `/stories/starts/[clientKey]`, `/account` and `/account/billing` have none.
- Simplest fix: one `app/(authenticated)/loading.tsx`. Keep the specific ones that match their screen's shape.
- **FACT.** Once streaming starts the status stays 200; a later `redirect()` or `notFound()` becomes a client redirect or a noindex tag. Put checks that need a real 307 or 404 above the boundary. Our layouts already do.
- Use `loading.tsx` when the page shows nothing useful without its data. Use `<Suspense>` around the slow part when the rest is useful. Do not add boundaries for fast reads.
- Rule: mentions `loading.tsx`, not where it is needed or the status effect. Enforce: a test that each page has a loading file at or above it, inside its route group.
- [Streaming](https://nextjs.org/docs/app/guides/streaming) · [loading.js](https://nextjs.org/docs/app/api-reference/file-conventions/loading)

### 5. Call the API from the browser; have no Server Actions

Honest comparison for our shape:

|                    | Browser to API               | Server Action                                                 |
| ------------------ | ---------------------------- | ------------------------------------------------------------- |
| Extra hop          | none                         | browser, Next, API                                            |
| Concurrency        | parallel                     | one at a time per client                                      |
| After a deployment | stable URL                   | action IDs can change                                         |
| Exposure           | one API                      | a second public POST surface                                  |
| Strength           | Query, SSE, idempotency keys | works before hydration; refreshes server UI in one round trip |

- **FACT.** The Server Action limits above are in Next's documentation. TanStack advises against Server Actions as a `queryFn`.
- **JUDGMENT.** With a same-origin API, cookie session and TanStack Query, direct calls are the mainstream and simpler choice. Server Actions suit apps where Next is the backend, or must hold a token.
- Rule: **contradicts WEB-2.** WEB-2 allows no Server Action; the rule allows them as "thin adapters". Enforce: `no-restricted-syntax` on the `'use server'` directive.
- [Server Actions](https://nextjs.org/docs/app/getting-started/mutating-data) · [Backend for frontend](https://nextjs.org/docs/app/guides/backend-for-frontend) · [TanStack SSR](https://tanstack.com/query/latest/docs/framework/react/guides/advanced-ssr)

### 6. Do not enable Cache Components now; decide at Next 17

- **FACT, sources disagree.** Since 16.4 the Next team recommends Cache Components for every app, and it becomes the default in Next 17 (early 2027). The CSP guide (updated 2026-11-16) still says Partial Prerendering is incompatible with nonce CSP.
- **JUDGMENT.** We gain little: pages are private, the API owns the data, and WEB-25 requires the nonce. It also rejects `dynamic = 'force-dynamic'`, and keeps up to 3 visited routes mounted but hidden, so forms and dialogs keep their state. That needs checking against our session-change handling.
- Never put a private read in `use cache`. Leave `experimental.staleTimes` at its default (0 for dynamic pages); TanStack Query owns browser freshness.
- Do not enable `experimental.useOffline`: it retries pending work, which conflicts with never auto-repeating a paid command.
- Rule: silent. Enforce: review only.
- [16.4](https://nextjs.org/blog/next-16-4) · [CSP](https://nextjs.org/docs/app/guides/content-security-policy) · [Migration](https://nextjs.org/docs/app/guides/migrating-to-cache-components)

### 7. Set a deployment ID so old tabs survive a release

- **FACT.** Without one, a tab opened before a release may request files that no longer exist. `deploymentId`, or `NEXT_DEPLOYMENT_ID` **at build time**, makes Next detect the mismatch and do a full page load. `Dockerfile.web` has `BUILD_ID` only as a label in the runtime stage.
- A full load discards component state, so unsaved text must be stored elsewhere first.
- Rule: misses it. Enforce: an image check that the build stage receives the value.
- [deploymentId](https://nextjs.org/docs/app/api-reference/config/next-config-js/deploymentId) · [Self-hosting](https://nextjs.org/docs/app/guides/self-hosting)

### 8. Keep access checks in each page, and read once per request

- **FACT.** Next advises checking close to the data; layouts do not re-render on navigation. For a separate backend it documents an "External HTTP APIs" model, which is ours.
- Wrap `requireOperator()` in `cache()` as `requireUser()` is. The Control layout and page both call it, and neither it nor `loadAdminEntry` is cached, so the API is probably asked twice per document request.
- Use `redirect()` for signed out and `notFound()` for hidden areas. Do not use `forbidden()`/`unauthorized()`: they need `experimental.authInterrupts`.
- `redirect()` and `notFound()` work by throwing. Call them outside `try/catch`.
- Start independent reads together with `Promise.all`. Session first, then the owner's data, is a real dependency and is fine.
- Rule: covers the checks; misses `cache()`, throwing and parallel reads. Enforce: review only.
- [Data security](https://nextjs.org/docs/app/guides/data-security) · [Authentication](https://nextjs.org/docs/app/guides/authentication)

### 9. Use the generated route types everywhere

- **FACT.** `PageProps<'/route'>` and `LayoutProps<'/route'>` are global. `billing/page.tsx` and `sign-in/page.tsx` write the type by hand; sign-in says `string`, but a repeated parameter arrives as `string[]`.
- Enable `typedRoutes: true` (stable, top level): wrong literal `href`s fail type checking. `next typegen` already runs in our typecheck.
- **JUDGMENT.** Packages under `packages/web/*` compile alone and probably will not see the host's routes, so the gain is mostly in `apps/web`. Not tested.
- Rule: shows `PageProps` in an example only. Enforce: `typedRoutes`; `no-restricted-syntax` for hand-written `searchParams` types.
- [typedRoutes](https://nextjs.org/docs/app/api-reference/config/next-config-js/typedRoutes)

### 10. Parse search parameters once per route; skip nuqs

- Write one parser per route that returns a typed result, used by server and browser. `packages/web/library/src/address.ts` is the model to copy.
- For browser-only changes use `history.pushState`/`replaceState`, which Next supports.
- **JUDGMENT.** nuqs is well regarded, but with about three users of URL state it is an extra dependency and provider. Reconsider when many filters appear.
- Rule: misses it. Enforce: a unit test per parser, including repeated values.
- [SPA guide](https://nextjs.org/docs/app/guides/single-page-applications) · [nuqs](https://nuqs.dev/docs/options)

### 11. Complete the gateway's part of self-hosting

- **FACT.** Our requirements give TLS, HSTS and compression to the gateway. A text search of `infra` found neither HSTS nor compression settings. Next still compresses its own responses by default.
- Set HSTS at the gateway. Hold back `preload`: it is hard to undo.
- Check that the gateway does not buffer streamed pages or SSE. I did not verify the Traefik setting.
- No custom cache handler is needed while nothing is cached.
- Rule: misses it. Enforce: a header test against the release gateway.

### 12. Add the small missing headers

- **FACT.** OWASP also lists `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-site`; we send neither. Confirm that sign-in uses redirects, not popups, before the first.
- The nonce's cost is that every page renders per request and HTML cannot be cached at a CDN. For a private app that is already paid.
- Optional: CSP violation reports, and Trusted Types in report-only mode.
- Rule: misses it. Enforce: extend the header test.
- [OWASP headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) · [Strict CSP](https://web.dev/articles/strict-csp)

### 13. Finish the metadata

- **FACT.** Every page has a title. There is no `robots` setting, icon or `viewport` theme colour.
- Set `robots: { index: false }` in the private layouts, and add `app/icon.svg`. A description and Open Graph image matter only for the public landing page. Nested `robots` and `openGraph` objects replace the parent's; they do not merge.
- Rule: misses it. Enforce: a test that each page exports a title and private layouts export `robots`.
- [Metadata](https://nextjs.org/docs/app/api-reference/functions/generate-metadata)

### 14. Turn off prefetch in long lists

- **FACT.** Each visible `<Link>` to a dynamic route causes a server render down to its loading boundary. Story rows and journal entries use the default.
- **JUDGMENT.** Use `prefetch={false}` for rows in long lists; keep the default for main navigation. Prefetch also means rendering must have no side effects.
- Rule: misses it. Enforce: review only.
- [Link](https://nextjs.org/docs/app/api-reference/components/link)

### 15. Catch errors that happen before hydration

- **FACT.** `BrowserReports` adds its error listeners in an effect, so earlier errors are lost. `instrumentation-client.ts` runs before hydration.
- Move the `error` and `unhandledrejection` listeners there; keep `useReportWebVitals` in the component.
- Rule: misses it. Enforce: a browser test with an early error.
- [instrumentation-client](https://nextjs.org/docs/app/api-reference/file-conventions/instrumentation-client)

### 16. Point agents at the installed Next documentation

- **FACT.** Next ships 456 documentation files matching the installed version in `apps/web/node_modules/next/dist/docs/`. We set `agentRules: false`, and no repository document mentions the folder.
- Add one line to the rule and the frontend skill: read the matching file before using a Next API.
- `next-devtools-mcp` gives agents live errors and routes from `next dev`. Optional, and only after the upgrade: before 16.3.8 a visited website could read that endpoint (CVE-2026-94486).
- [AI agents](https://nextjs.org/docs/app/guides/ai-agents)

### 17. Lint the packages where the screens live

- **FACT.** The `@next/next` rules and our `offscreen-web/no-client-server-reach` cover only `apps/web/**`. Most `<Link>`s and screens are in `packages/web/**`.
- Extend both. Rules that look for an `app` or `pages` folder may need `settings.next.rootDir`.

### 18. Fonts, images, scripts: rules for the day they arrive

None is used today, which is fine.

- **Font:** `next/font/local`, which satisfies `font-src 'self'` and avoids layout shift.
- **Public images:** `next/image` with `sizes`.
- **Private API images:** **JUDGMENT,** a plain `<img>` with width and height; the optimizer probably cannot use the reader's session.
- **Third-party script:** `next/script` with the nonce.

## 2. The rule file: outdated, wrong or vague

1. "Server Actions … are thin adapters" and "`useActionState` for simple forms" conflict with WEB-2 (finding 5).
2. "error (message + retry …)" must name `retry` and `catchError`.
3. "Enforcement notes" says the React Hooks and Query rules cover `apps/web/**` and `packages/web/authn/**`. The config applies Query to all of `packages/web/*`.
4. The sample page omits `PageIdentity`, which the rule requires elsewhere.
5. It bans deep relative imports of the host's server module, but `app/error.tsx`, `global-error.tsx`, `layout.tsx` and `browser-reports/route.ts` use `../src/...`. Say plainly: always `@/`.
6. `_private` folders are optional: files in `app/` are not routes unless named `page` or `route`.
7. Silent on status codes, prefetch, bundle size, metadata, deployment ID, search parameters and upgrades.

## 3. Topics nobody asked about

- **Next 17 (early 2027)** removes webpack and enables Cache Components by default. Plan it as its own issue, with the nonce decision.
- **Dual module formats** (finding 2) have a cost beyond size: two Zod copies mean `instanceof ZodError` can fail across them.
- **Reload on release** needs a decision on where unsaved text lives.
- **No lab performance check found.** Run Lighthouse once on the built app for a baseline; our web-vitals reports then give the real numbers.
- **React Compiler** is stable as `reactCompiler: true`, opt-in. It belongs to the React topic.

### Official production checklist, read in full

Source: [updated 2026-11-25](https://nextjs.org/docs/app/guides/production-checklist).

- **Met:** Server Components, layouts, `<Link>`, error and 404 pages, `global-error`, environment variables, CSP, TypeScript plugin, accessibility lint, `useReportWebVitals`, page titles.
- **Missed or partial:** loading UI on five routes; bundle analysis; `'use client'` size cost; Lighthouse; robots and sitemap; Open Graph image; the optimizer left on while unused.
- **Deliberately not followed:** Server Actions for forms; data caching; `global-not-found` (experimental; our root 404 is enough); tainting (experimental; `server-only` and parsed results cover it); Route Handlers as the browser's path to the backend.
