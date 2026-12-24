# What a non-frontend-expert owner is probably missing

**Verdict.** Unusually well covered already: real Web Vitals reports, 320 px, zoom and Tab checks on real pages, safe markdown, reader-friendly scrolling, axe on every component. The gaps are small and concrete: one real hydration defect, an end-to-end accessibility check that silently ignores the rules for headings and touch size, focus lost when a pressed button becomes disabled, no skip link, stories in other languages read out as English, and no stated browser policy. Several good things are built but not in the rule, so the next package may not repeat them.

FACT = checked in our code, by an experiment, or at the linked source. JUDGMENT = mine. Other reports own React, data, Next, tokens and forms.

## 0. The map

Importance is for this product now: signed-in, text-heavy, early, one interface language.

| Concern                                    | Our rule today                                    | Importance                  |
| ------------------------------------------ | ------------------------------------------------- | --------------------------- |
| Semantics, keyboard, focus, live regions   | Partly: one dense bullet, no "how"                | **High**                    |
| Skip link, one `h1`, landmarks             | Missing (screens mostly do it)                    | **High**                    |
| Checking accessibility beyond automation   | Missing                                           | **High**                    |
| Dates, time zones, hydration               | Missing, one live defect                          | **High**                    |
| Language and direction of story text       | Missing                                           | **High**                    |
| JavaScript weight budget                   | Missing (next.md 2)                               | **High**                    |
| Browser support policy                     | Missing                                           | Medium, one line            |
| Web Vitals from real users                 | Built (WEB-51, objective WEB-56), not in the rule | Medium                      |
| UI wording                                 | Missing                                           | Medium                      |
| Long-form reading, scroll                  | Built in Story Play, not in the rule              | Medium                      |
| Browser storage                            | Partly: only paid-operation records               | Medium                      |
| Multiple tabs, back/forward cache, offline | Partly: session change and paid commands          | Medium                      |
| Test-quality lint                          | Missing                                           | Medium                      |
| Untrusted markdown, redirects, new tabs    | Built and good, not in the rule                   | Medium: write it down       |
| Third-party scripts, analytics privacy     | CSP blocks scripts; the rule is silent            | Low until the first request |
| Leaks: listeners, streams, timers          | Covered ("clean up") and tested                   | Low                         |
| Visual regression                          | Covered for components                            | Low                         |
| New-dependency policy                      | Partly ("first real consumer")                    | Low                         |
| Interface translation                      | Missing                                           | Low, decide "not now"       |
| Virtualized lists                          | Partly (frontend skill)                           | Low                         |
| Keyboard shortcuts, print, PWA             | Missing                                           | None now                    |

Map built from: [Vercel Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/README.md), [WCAG 2.2 additions](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/), GOV.UK manual, [OWASP HTML5](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html), web.dev.

## 1. Findings, by value

### 1. Never format a date or time in server-rendered output without fixing the zone and locale

- **FACT, a real defect: billing.** `BillingScreen` receives `initial` from the server and calls `statusText(...)` in its first render. `membership-status.ts` uses `toLocaleDateString(undefined, …)`, so the server uses its own zone and locale, the browser the reader's.
- **FACT, experiment** using the package's own React in production mode, a minimal component with the same call, server in UTC, browser in UTC+2: React raised error #418, **discarded and rebuilt the server HTML** (the button was a different DOM node afterwards), and the date changed from 1 to 2 February. It affects members with a period end, whenever locale or day differs.
- **FACT: admin `LocalTime` is safe today, by accident.** Its data comes from `useQuery` with no server prefetch, so no date is in the first HTML. It would break if admin pages adopt server prefetching (data.md 3).
- Why tests miss it: specs only `render()`; and one developer's machine usually shares a zone and locale with its browser.
- **Convention:** one shared `<LocalTime iso>` is the only way to show an instant. JUDGMENT, simplest version: render a fixed form on the server (`en`, UTC, with the zone named), then the local form after hydration through `useSyncExternalStore` with a server snapshot. A small visible change is acceptable for a billing date. Next's guide uses an [inline script](https://nextjs.org/docs/app/guides/preventing-flash-before-hydration) to avoid it; not worth it here.
- `suppressHydrationWarning` alone is wrong: React then [keeps the server's text](https://react.dev/reference/react-dom/client/hydrateRoot).
- **Consequence:** `statusText` can no longer return one string containing a date.
- Interface language is English, so pass `'en'` rather than `undefined`; otherwise an English sentence gets a German date. Only the zone is the reader's.
- Money: `admin/src/money.ts` uses exact `BigInt` with fixed form. Good. Do not convert to `Number` for `Intl`.
- **Rule:** misses it. **Enforce:** `no-restricted-syntax` on `toLocale*String` and `Intl.DateTimeFormat` outside that component; one server-render-then-hydrate spec under a different `TZ`; run the end-to-end web server with `TZ=UTC` and the browser with a different Playwright `timezoneId`.

### 2. Make the end-to-end accessibility check see what it now ignores

- **FACT.** `readBarriers` keeps only `serious` and `critical`. In the installed axe 4.14.1, `page-has-heading-one`, `landmark-one-main`, `heading-order`, `region` and `skip-link` are `moderate`, so they run and are thrown away. `target-size` is **off by default** and runs only when its tag or rule is requested.
- Storybook requests `wcag22aa`, so components are checked for size, but it excludes best-practice rules. Net: nothing checks headings or landmarks.
- **Do:** fail on any violation, and enable `target-size`. Run once in dark and once with forced colors for one or two pages, not all. Admin pages are absent from `usable.spec.ts`; add them.
- **Limits.** Deque, which makes axe, reports [57% of issues by volume, but only 16 of 50 criteria](https://www.deque.com/blog/automated-testing-study-identifies-57-percent-of-digital-accessibility-issues). No independent replication found. Playwright's docs also require [manual assessment](https://playwright.dev/docs/accessibility-testing).

### 3. A button that disables itself on press must keep focus

- **FACT.** Our pattern is `disabled={pending}`. A natively disabled button cannot hold focus, so a keyboard or screen-reader user is dropped to the top of the page. It affects paid choices, Subscribe, sign-out and Refresh.
- `use-account-action.ts` contains about 50 lines (`useFocusReturn`) to repair this after a failure.
- **FACT.** Base UI Button already has `focusableWhenDisabled`, documented for exactly this: ["so focus remains on the button while it is disabled"](https://base-ui.com/react/components/button).
- **Convention:** a control busy because of its own press uses `focusableWhenDisabled`; a control unavailable for another reason stays plainly `disabled` with the reason in text. A `pending` prop on our Button would make it uniform. FACT, from the installed source: it then renders `aria-disabled` instead of `disabled`, so our `disabled:` styles stop applying and need `data-disabled:` or `aria-disabled:` beside them.
- JUDGMENT: `useFocusReturn` could then mostly be deleted. In `ChoiceList` the option also switches component type (`PaidButton` to `Button`), which remounts it and would still lose focus.
- **Enforce:** component spec: press, then `toHaveFocus()`.

### 4. Navigation: title, one `h1`, `main`, skip link. Nothing custom

- **FACT.** Next announces client navigation from [`document.title`, then `h1`, then the path](https://nextjs.org/docs/architecture/accessibility). Every page has a title. In 16.3.5 the router also calls `focus()` on the new page's first element, which does nothing for a `<main>` without `tabIndex`.
- **FACT.** There is no skip link, although every signed-in page repeats a header of five links. [GOV.UK](https://design-system.service.gov.uk/components/skip-link/) puts one on every page, right after `<body>`.
- **Do:** in the authenticated layout, a "Skip to content" link as the first element and one `<div id="content" tabIndex={-1}>` around `children`. One file, no edits in fifteen screens. Same for Control.
- **Do not** add a custom focus manager on route change. JUDGMENT: the announcement plus a skip link is enough; I found no official Next guidance beyond it.
- **Convention:** each screen renders exactly one `<main>` and one `<h1>` in **every** state, including loading, refused and error. Now's pending state and `loading.tsx` have no `h1`.
- A sticky element must not hide the focused control ([WCAG 2.4.11](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/)). Check "Read new passage", which is `sticky bottom-4`.

### 5. Live regions: always mounted, only for changes, one per screen

- **FACT.** [MDN](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Guides/Live_regions): start with an empty region, then change its text. The [W3C technique](https://www.w3.org/WAI/WCAG22/Techniques/aria/ARIA22) tests that the role exists _before_ the message. `alert` is more forgiving than `status` when inserted.
- **FACT.** Now does it right: one persistent `role="status"`, one persistent alert container, wording that changes only on a transition. About twenty other places mount `<p role="status">` together with its text. Some are not status messages at all ("No accounts are granted to you.", "Usage is not available"): plain text is correct there.
- **Convention:** Now is the pattern. Empty, refused and unavailable states are plain paragraphs. `aria-live` is not added to an element that already has `role="alert"`.
- **Long generation:** announce received, writing, ready; never each step or token. Already our behavior (SPW-34) and product policy.
- **If passages ever stream as text:** keep the text out of live regions, announce once at completion. [Community testing](https://azukiazusa.dev/en/blog/accessible-streaming-chat-ui) favours this; [another author](https://www.smashingmagazine.com/2026/05/designing-stable-interfaces-streaming-content/) suggests `role="log"` on the text. Sources disagree, no standard exists; for long prose I recommend the first.
- **Enforce:** review only.

### 6. Mark story text with its direction and language, and keep its paragraphs

- **FACT.** The product allows a story in any language (stakeholders.md), but the document is `lang="en"` and no story text carries `lang` or `dir`. A French story is read with English pronunciation; a Hebrew one is laid out left to right. WCAG [3.1.2, level AA](https://www.w3.org/WAI/WCAG22/Understanding/language-of-parts.html), our own target.
- **Do now:** `dir="auto"` on every element showing participant or generated text (titles, passages, options, previews, prompt field). MDN: use it for ["data coming from user input"](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/dir). Use logical utilities (`text-start`, `ps-`, `ms-`), not left/right.
- **Needs a requirement:** `lang` needs the story's language in the API answer. The Storyteller could state it. Do not guess in the browser.
- **FACT.** `Passage` puts the whole text into one `<p>` with `whitespace-pre-wrap`. A screen reader then has one paragraph to step through. JUDGMENT: split on blank lines into real `<p>` elements in one shared `Prose` component; this stays "exact text, as text".
- **Enforce:** a spec for `dir`; restricted class names for `text-left`, `pl-`, `ml-` (JUDGMENT, optional).

### 7. State a browser policy: Baseline Widely available

- **Rule text:** "We support browsers of Baseline Widely available (features in Chrome, Edge, Firefox and Safari for 30 months). Newer features only as an enhancement whose absence costs nothing. No polyfills, no `browserslist` file."
- **FACT.** Next's installed default target was generated from `baseline widely available` (Chrome 111, Safari 16.4, Firefox 111). [Tailwind 4](https://tailwindcss.com/docs/compatibility) needs Firefox 128, so that is the true floor.
- [What Baseline means](https://web.dev/how-to-use-baseline). A lint plugin is not needed yet (JUDGMENT).
- **FACT.** All browser tests use Chromium only. Safari is where scrolling, dialogs and focus differ most. Run the page-usability cases on Playwright WebKit in the after-landing CI, not in the local loop. [GOV.UK](https://www.gov.uk/service-manual/technology/designing-for-different-browsers-and-devices) includes Safari on iOS and macOS in its list.

### 8. Performance: one build budget, field data, no Lighthouse CI

- **Budget:** per-route JavaScript size from the build, checked by a small test (next.md 2). Deterministic, no new dependency.
- **Truth:** INP needs real interactions. [web.dev](https://web.dev/articles/inp): Total Blocking Time is a proxy, "not a substitute". Good is 200 ms or less at the 75th percentile, which is WEB-56.
- **Lighthouse CI: no.** JUDGMENT: it needs signed-in pages, repeated runs and a report store, and is noisy; its [default upload is public](https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/getting-started.md). Run it by hand once per release.
- WEB-51 and WEB-56 should be named in the rule. WEB-56 still says "nothing is measured" while the reporter exists; reconcile.

### 9. Test-quality lint: add both plugins, enable a chosen part

**FACT.** Both support ESLint 9 and 10 and flat config: `eslint-plugin-testing-library` 7.16.3 (`configs['flat/react']`) and `eslint-plugin-jest-dom` 5.12.5 (`configs['flat/recommended']`). I ran them on a copy of our 218 specs, without type information:

| Rule                                                                                  | Hits  | Advice                                                          |
| ------------------------------------------------------------------------------------- | ----- | --------------------------------------------------------------- |
| `await-async-*`, `no-wait-for-side-effects`, `no-wait-for-snapshot`, `prefer-find-by` | 0     | On: guards against real false passes                            |
| `no-manual-cleanup`, `no-unnecessary-act`                                             | 12, 1 | On, fix                                                         |
| `prefer-screen-queries`                                                               | 38    | On, fix                                                         |
| `no-container`, `no-node-access`                                                      | 6, 44 | On, fix. Allow in design-system specs, which must look at slots |
| `render-result-naming-convention`                                                     | 24    | Off: naming only                                                |
| `jest-dom/prefer-in-document`                                                         | 101   | On, autofix. Read the diff: it also rewrites count checks       |
| other `jest-dom/*`                                                                    | 31    | On, autofix                                                     |

Kent C. Dodds rates the plugins ["medium"](https://kentcdodds.com/blog/common-mistakes-with-react-testing-library), but the mistakes they catch "high".

### 10. Component tests: keep happy-dom for logic, the real browser for what is visual

- **FACT, disagreement.** Vitest calls browser mode ["the recommended approach for component testing"](https://vitest.dev/guide/browser/component-testing); it also says simulated DOMs suit [many projects](https://vitest.dev/guide/browser/why) and that starting a browser takes time.
- **JUDGMENT.** Our split in `testing.md` is right: state, wording, requests in happy-dom with MSW; focus, layout, contrast, forced colors as stories. Do not migrate 218 specs. Add one sentence: _if a spec must fake layout, scrolling, `matchMedia` or focus, it belongs in the browser._
- MSW (2.11.3, latest 3.0.13) and happy-dom (18.0.1, latest 21.0.4) are each at least one major version behind. An ordinary upgrade issue; I did not read their migration guides.

### 11. Long reading: write down what Story Play already does

- **FACT.** `use-new-passage.ts` never scrolls or moves focus by itself; it offers "Read new passage" when the reader is elsewhere. This is the right pattern.
- **Convention:** nothing that arrives moves the reader. New content is inserted below or offered by a button. Images reserve their size. If text streams later: follow only while the reader is at the end, stop at the first scroll up.
- Scroll anchoring by the browser is only [Baseline newly available (September 2026)](https://developer.mozilla.org/en-US/docs/Web/CSS/overflow-anchor), so insertion _above_ the reader is not protected in older Safari.
- **Virtualization: no.** It breaks find-in-page, selection and screen-reader reading. For a very long Journal, first try [`content-visibility: auto`](https://web.dev/articles/content-visibility) with `contain-intrinsic-size`, which keeps text searchable. Only after measuring.

### 12. Browser storage: a short table in the rule

| Store                      | For                                              | Never                           |
| -------------------------- | ------------------------------------------------ | ------------------------------- |
| HttpOnly cookie            | the session                                      | readable by scripts             |
| `sessionStorage`           | an unresolved paid command, keyed by session tag | story text                      |
| `localStorage`             | harmless device preferences (workbench panels)   | anything private or identifying |
| account data on the server | settings, drafts                                 |                                 |

- **Convention:** every read is parsed with a schema and wrapped in `try`; keys start `offscreen.`; one module per key. All true today; the rule states only part. OWASP: prefer `sessionStorage`, assume [XSS can read it](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).
- **Gap a person will feel.** The Story Prompt lives in `useState`, so a reload, a closed tab or a release reload loses it. Server drafts are specified but not built (STW-35). Until then a leave warning (`use-leave-warning.ts` exists in admin) is the cheapest protection.

### 13. Tabs, back button, offline

- **Live streams per tab. FACT.** Without HTTP/2 a browser allows [six connections per site across all tabs](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events). Six open stories would then block every request. I found no HTTP/2 requirement for our gateway; add one and test it.
- **Back from Stripe.** `useMembershipAction` stays busy after success because "the page is being left". If the browser restores the page from memory, Subscribe stays disabled. HYPOTHESIS, not reproduced: our `no-store` pages are often excluded from that cache. Cheap fix: reset on `pageshow` when `event.persisted`.
- **After sign-out,** Chrome [evicts `no-store` pages when cookies change](https://developer.chrome.com/docs/web-platform/bfcache-ccns). Other browsers not verified; one manual check of Back after sign-out in Safari.
- Never use `unload`; use `pagehide` ([bfcache](https://web.dev/articles/bfcache)).
- Offline: the current notice is enough. No service worker.

### 14. Client security: good, but only in code

- **FACT, `document-viewer`.** `react-markdown` with `skipHtml`, no raw-HTML plugin, links limited to `https:` and in-page fragments, images shown as text (so generated text cannot call out by loading an image), heading ids prefixed, `noopener noreferrer`. No defect found.
- **FACT, `returnDestination`.** Rejects `//`, backslashes, dot segments, control characters and repeated encoding. No open redirect found.
- **FACT.** No `dangerouslySetInnerHTML` in our source.
- **Rule text to add:** untrusted text is rendered as text or through `document-viewer`, the only markdown renderer; no `rehype-raw`; every redirect target passes `returnDestination` or comes from the API; no third-party script without an owner decision.
- **Enforce:** `@eslint-react/dom-no-dangerously-set-innerhtml` (in the installed 5.30.8; confirm our preset enables it) and a restricted import of `react-markdown` outside that package.

### 15. UI wording: one page of conventions, no translation library

- **FACT.** The same failure is worded several ways: "could not be read", "could not be loaded", "We could not load", "We could not read", "is unavailable right now", "is not available", "Could not display". "Try again" is consistent.
- **Convention:** sentence case; a button is a verb plus object; an error says _what happened, what it means for the person, what to do_ ([NN/g](https://www.nngroup.com/articles/error-message-guidelines/)); no codes or blame; one pattern per case: `<Thing> could not be loaded.` + Try again. For money: always say whether anything was started. We already do that well.
- **Translation: do not extract now.** One interface language; extraction makes every screen harder to read. Keep it cheap for later: whole sentences, never glued fragments; plurals through `Intl.PluralRules` or a helper; wording in topic modules (`story-text.ts`, `refusals.ts`), as today.

### 16. Dependency weight

**Rule text:** a new browser dependency states its gzip size, what native feature or existing package was considered, whether it is maintained, and passes the route budget. Prefer `Intl` over a date library: none is installed, keep it so. Exact pins as today.

### 17. A manual accessibility pass, small and scheduled

Per significant new screen, about ten minutes: keyboard only; NVDA with Chrome or Firefox (free, on this Windows machine); Windows contrast theme; reduced motion; 400% zoom. Once before public launch: VoiceOver on an iPhone, and TalkBack. [GOV.UK's combinations](https://www.gov.uk/service-manual/technology/testing-with-assistive-technologies). SPW-34 already says "not checked with a screen reader". An agent cannot do this; record it as a person's demonstration.

## 2. The current rule: wrong, outdated or vague

1. The accessibility bullet should become a short section: page skeleton, focus, live regions, target size, language, how it is verified.
2. "async status announced (`role="status"`/`aria-live`…)" invites today's mistake. Say: persistent region, changes only.
3. "preserve the 44px authentication touch targets" is a special case without a general rule. AA requires 24 px; our default button is 32 px, `xs` is 24 px. Suggest: 24 minimum everywhere, 44 for primary actions on touch. Story options are at least 32 px high today, yet they are the product's main control.
4. "Four explicit states" omits _refused_ and _stale but shown_, which our screens already have.
5. "no fixed pixel widths … test at a narrow and a wide viewport" should name 320 px and 200% zoom, as the tests do.
6. `testing.md` never says what automated accessibility checks cannot prove.

## 3. Topics nobody asked about

- **Dates today, everything tomorrow:** seeding queries from the server (data.md 3) makes more components render on the server. Land finding 1 first.
- **Print or export of a story:** nothing in product documents that I found; an owner question, not a frontend rule. A plain semantic page already prints adequately.
- **Keyboard shortcuts:** none, keep none. Single-key shortcuts bring a WCAG duty to switch them off.
- **Analytics:** we send route templates and numbers only. Any product analytics tool is an owner decision (consent, CSP, privacy page).

## Suggested order

1 and 2 (small, real), 3 and 4, `dir="auto"` from 6, lint 9, then rule text for 5, 7, 11, 12, 14 to 17. Owner decisions: story language in the contract (6), prompt draft protection until drafts are built (12), 44 px for main controls (2.3).

**Not verified:** screen-reader behavior; WebKit; the billing mismatch in the running application (shown only in an isolated reproduction); back/forward-cache behavior; HTTP/2 at the gateway.
