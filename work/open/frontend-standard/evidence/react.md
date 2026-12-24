# React itself: findings

Read 2026-12-24. "Measured" means I ran it read-only against this repository (eslint-plugin-react-hooks 7.1.1, @eslint-react 5.30.8, `src/` of every web package plus `apps/web`; 480 files). FACT carries a URL; JUDGMENT is mine. The WebFetch tool returns page text through a small model, so quotes marked "…" should be checked before they are copied into a rule.

**Overall:** the React foundation is stronger than usual. Lint already runs at the strictest preset with `--max-warnings 0`, so every "warning" rule blocks. The gaps are (a) conventions never written down, so packages differ, (b) one wrong recovery call, (c) no error containment below the route.

## 1. Findings, by value here

### 1.1 `error.tsx` and `global-error.tsx` must recover with `retry()`, not `reset()`

- FACT: `retry` re-fetches and re-renders; stable since 16.3.0. `reset` "only clears the error state and re-renders without re-fetching, which means it won't recover from Server Component errors". `error` should be typed `unknown` and narrowed, because a client can throw anything. https://nextjs.org/docs/app/api-reference/file-conventions/error , https://nextjs.org/docs/app/api-reference/functions/catchError
- Measured: both `apps/web/app/error.tsx` and `apps/web/app/global-error.tsx` call `reset`. `retry` is in the installed typings. So "Try again" after a failed server read is likely to do nothing useful. That consequence is from the docs; I did not run it.
- Current rule: says only "`error.tsx` at route level". Missing.
- Enforce: a spec on each file; optionally `no-restricted-syntax` on a destructured `reset` in `**/{error,global-error}.tsx`.

### 1.2 Separate expected failures from bugs, and contain bugs below the page

- Convention: expected failures (refused, offline, invalid) are values or query states shown in place; only bugs throw. Put a boundary around a region that can fail while the rest stays useful.
- FACT: Next draws exactly this line, and boundaries do not catch event-handler or async errors, except errors thrown inside `startTransition`. https://nextjs.org/docs/app/getting-started/error-handling . `catchError` from `next/error` (stable 16.3) makes a component-level boundary that lets `redirect()`/`notFound()` through and clears on navigation. No extra library needed.
- Measured: the only boundaries are the root `error.tsx` and `global-error.tsx`. One render bug in a side panel or in rendered markdown replaces the whole page, including the story and any unsent draft.
- JUDGMENT: add `error.tsx` per route group ((authenticated), (control)) so the shell survives, and one `catchError` boundary around rendered long-form text and developer panels. Not around every component. Web packages may already peer-depend on `next`; the design system may not.
- Rule: missing. Enforce: review; `react-hooks/error-boundaries` (on) already refuses try/catch around JSX.

### 1.3 Model exclusive states as one discriminated union, never as parallel booleans

- FACT: React's principles are group related state, avoid contradictions, redundancy, duplication and deep nesting; replace `isSending`+`isSent` with one `status`. https://react.dev/learn/choosing-the-state-structure

```tsx
// Bad: 4 combinations, 1 impossible
const [pending, setPending] = useState(false);
const [failed, setFailed] = useState(false);
// Good
const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle');
```

- Seen: `authn/src/components/use-account-action.ts` (the bad case above); `useCommand` returns `record`, `unreadable`, `sending`, `checking`, `blocked`, `notice`; `useStart` is similar. Good example already here: `StreamConnection` in `use-story-events.ts`.
- Applies to **props and hook results** too: a component taking `failed`, `disabled`, `maximum` separately pushes the contradiction to its caller. Independent facts (open, checked) stay booleans.
- Rule: links the page but never states it. Enforce: `switch-exhaustiveness-check` (on) checks each `switch`; choosing the union is review only.

### 1.4 Reset with `key`; do not reset or mirror props

- FACT: pass `key` to reset a subtree; do not copy a prop into state; a prop read only once is named `initialX`/`defaultX`. https://react.dev/learn/preserving-and-resetting-state , https://react.dev/learn/choosing-the-state-structure
- The page example in the rule already uses `key={storyId}` but never says why. `use-story-events.ts` hand-tags its state with a `scope`, while the sibling `use-dev-events.ts` has the same problem and relies on being remounted: two answers to one question. Pick `key` at the screen and, once every mount is shown to be keyed, drop the tag.
- When not: keeping the old view on purpose during a change (`placeholderData` or a transition).
- Enforce: `react-hooks/set-state-in-effect` and `set-state-in-render` (on). Also `react-hooks/no-deriving-state-in-effects`: exists, off by default, **0 violations measured**.

### 1.5 Say what an Effect may do, and use `useEffectEvent` for its non-reactive part

- FACT: Effects synchronize with an external system; anything caused by a click belongs in the handler; notifying a parent belongs in the same handler; external stores use `useSyncExternalStore`. https://react.dev/learn/you-might-not-need-an-effect
- FACT: `useEffectEvent` (19.2) is for "events" fired from an Effect. Never in a dependency list, never passed to other components or hooks, never to silence the dependency rule. Wrap callbacks a custom hook receives in it. https://react.dev/reference/react/useEffectEvent , https://react.dev/learn/reusing-logic-with-custom-hooks
- Measured: 14 effects in the feature packages, 0 `useEffectEvent`. JUDGMENT: convert nothing; name it as the approved answer so nobody disables `exhaustive-deps`.
- FACT: "whenever you write an Effect, consider whether it would be clearer to also wrap it in a custom Hook"; never `useMount`/`useEffectOnce`. JUDGMENT: rule "an effect lives in a named `use-*.ts`, not in a screen" (3 screens hold one: now, launch-status, archive).
- An effect-sent request (`use-refresh-on-return.ts`) is legitimate only when _arriving_ is the cause and the call is safe to repeat. Say so; paid commands never.
- Enforce: existing rules, plus review.

### 1.6 Do not hand-memoize; state the three exceptions

- FACT: memoization helps only when a calculation is noticeably slow (about 1 ms), when passed to a `memo` component, or when used as another hook's dependency. Prefer `children`, local state and pure render. It is an optimization, never a guarantee. https://react.dev/reference/react/useMemo
- Measured: 2 `useMemo` and 2 `useCallback` in production code. Already right. Check the two `useCallback`s in `use-command.ts`: keep them only if an effect or memoized child depends on them.
- Rule: missing (only the skill has "memoize where useful"). Enforce: `preserve-manual-memoization`, `use-memo` (on); the need itself is review only.

### 1.7 React Compiler: ready, optional, and its own measured change

- FACT: stable; React "encourage[s] everyone" to use it and for new code relies on it instead of `useMemo`/`useCallback`, which remain as escape hatches; leave existing memoization in place or test its removal. https://react.dev/learn/react-compiler/introduction
- FACT: in Next 16 it is `reactCompiler: true` plus `babel-plugin-react-compiler`; off by default because of build cost (Babel). https://nextjs.org/docs/app/api-reference/config/next-config-js/reactCompiler , https://nextjs.org/blog/next-16 . The Rust version (`experimental.turbopackRustReactCompiler`) is experimental. https://nextjs.org/blog/next-16-3-turbopack
- FACT: what breaks is code that needs memoization to be _correct_. https://react.dev/learn/react-compiler/debugging
- Measured: the compiler lint rules pass. With the normally hidden `react-hooks/todo` rule on, it reports only two places the compiler would skip: `allowance-draft.tsx` (BigInt literal) and `illustration.tsx` (`try/finally` without `catch`). Skipping is safe. I did **not** build with it.
- JUDGMENT: the code is ready, but no rerender problem has been measured, so it is not urgent. Try it as a separate change (Babel version, no `'use memo'` annotations), compare build time and run the e2e suite; keep it if the build cost is small. Vitest would still test uncompiled code, so e2e is the proof. Rules 1.6 hold either way.

### 1.8 Custom hooks: one purpose, a named result type, small return

- FACT: no `use` prefix unless it calls a hook; hooks are for concrete use cases. https://react.dev/learn/reusing-logic-with-custom-hooks (`no-unnecessary-use-prefix`, on.)
- JUDGMENT, conventions to write down:
  - One value: return it. Two in the `useState` shape: a tuple. Otherwise a named object.
  - Give a shared result an exported type (`StartControl`), not `ReturnType<typeof useStart>` in consumers' props (seen in `use-start-draft.ts`, `unresolved-start.tsx`, `current-story.tsx`).
  - Return commands as verbs (`send`, `dismiss`) and one status union (1.3). A hook returning about 8+ members is usually two hooks (`useStartDraft` returns 9, setters included).
  - Extract when it hides an effect, a subscription or a command, or has a second user. Do not wrap one `useState`.
  - No React inside: a plain function. The rule already has this.
- Harmonize: a synchronous `useRef` "already sent" guard is written separately in four command hooks (`use-start`, `use-membership-action`, `use-command`, `use-account-action`; `use-refresh-on-return` has a once-only variant). It protects money, so it should have one owner and one test. Check first whether their release rules really match; they differ today.
- Enforce: review only.

### 1.9 Actions hooks: do not migrate commands to them

- FACT: `useActionState` queues calls and runs them one after another; a throw cancels the queue and shows the error boundary; aborting does not undo the server's work. https://react.dev/reference/react/useActionState . A `<form action>` resets uncontrolled fields after success. https://react.dev/blog/2024/12/05/react-19 . `useOptimistic` reverts when the Action ends. https://react.dev/reference/react/useOptimistic
- JUDGMENT: this backend is a separate API and TanStack Query owns mutations. A second pending/error mechanism would be duplicate machinery, and queueing a second click is wrong for paid commands. So: **commands to the API use `useMutation`, always.** `useActionState`/`useFormStatus` only for a form posting to a Next Server Action, and the repo uses none.
- `useOptimistic`: not beside Query's own pattern. `useTransition`/`useDeferredValue`: only for a measured slow render or pending navigation.
- `use(Context)` replaces `useContext`, `<Context>` replaces `.Provider`, `ref` is a prop: all enforced already (`no-use-context`, `no-context-provider`, `no-forward-ref`). `use(promise)`: only for a promise passed from a Server Component, never one created in render.
- Contradicts the current rule (see section 2).

### 1.10 Ref callbacks may return their cleanup

- FACT: and TypeScript rejects other implicit returns, so use block bodies. https://react.dev/blog/2024/12/05/react-19 . Compiler-enforced; one line is enough.

### 1.11 Components: composition before flags, controlled first, honest names

- FACT: a component should be concerned with one thing. https://react.dev/learn/thinking-in-react . Maintainer advice: few props, avoid booleans, favor composition, "controlled first, uncontrolled if necessary". https://tkdodo.eu/blog/designing-design-systems . Compound components suit mostly static content; use a props API for dynamic lists and slots for fixed order. https://tkdodo.eu/blog/building-type-safe-compound-components (last point read in search results only.)
- JUDGMENT: feature packages use plain props and named `ReactNode` slots; compound components stay in the design system. No render props where `children` works.
- Size is already gated (function 60 lines, file 300, complexity 10).
- Boolean names: adjectives without a prefix dominate here (`failed`, `disabled`, `locked`) beside `isRetrying`, `stateIsCurrent`, `isCurrent`. HTML and Base UI use bare adjectives. Choose: **props are bare adjectives; local variables and functions are `is/has/can`.** Review only.
- Context: only for values many distant components read (session scope); split state from commands only when rerenders are measured. `no-unstable-context-value` is on. https://react.dev/learn/scaling-up-with-reducer-and-context
- Reducer: when several handlers update the same state, one action per user interaction, pure function in its own file. Zero in use; that is fine. https://react.dev/learn/extracting-state-logic-into-a-reducer

### 1.12 Event names: `onX` props, `handleX` functions

- FACT: official convention, with domain names encouraged for props (`onSmash`). https://react.dev/learn/responding-to-events
- Measured: props comply; there are **no** `handle*` functions. Handlers are verbs (`submit`, `retry`, `confirm`) or inline.
- JUDGMENT: take the mainstream form for functions that receive a DOM event (`handleSubmit(event)`); keep verbs for commands without an event (`retry()`, `send()`).
- Enforce: review only.

### 1.13 Readable JSX

- Render nothing with `&&` on a real boolean; use a ternary only for two real alternatives. FACT: never a number on the left. https://react.dev/learn/conditional-rendering . `no-leaked-conditional-rendering` is on, so `&&` is safe here, and `cond ? <A/> : null` has no remaining purpose. Measured mixture: 66 `&&`, 36 `: null`. Choose `&&`.
- Whole-component states go in early returns, most exceptional first, after the hooks; a `kind` goes in a `switch` with one component per case. `archive-screen.tsx` is the model. Its `default: const x: never` block repeats what `switch-exhaustiveness-check` enforces.
- Return `null` rarely; let the parent decide. No nested ternaries (`no-nested-ternary`, on). Keys are record ids, never the index (`no-missing-key`, `no-array-index-key`, on).

### 1.14 Order inside a file

JUDGMENT; no official source, only common practice. (1) `'use client'`, (2) imports, (3) props type, (4) the exported component, (5) its private subcomponents and helpers below. Function declarations hoist, so the reader meets the main thing first. `archive-screen.tsx` does this; `picker-dialog.tsx` and `allowance-draft.tsx` do the reverse. Inside a component: hooks, derived values, handlers, early returns, JSX. Early returns come after all hooks (`rules-of-hooks`).

### 1.15 One _exported_ component per file, private helpers allowed

- FACT: React permits several named exports and calls it team choice. https://react.dev/learn/importing-and-exporting-components
- Measured: 33 files declare more than one component; mostly private parts, which is good colocation. Exceptions export several unrelated ones.
- Rule to write: a file exports one component, named as the file; private parts stay until a second file needs them or the file nears its limit. A small family (`read-states.tsx`, design-system compounds) is allowed when always used together.
- Enforce: review only.

### 1.16 Folders and harmony

- FACT: Next is unopinionated: "choose a strategy that works … and be consistent". https://nextjs.org/docs/app/getting-started/project-structure . Bulletproof React: feature folders, only the subfolders needed, no cross-feature imports, one-way flow shared → features → app. https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md . Kent C. Dodds: "Place code as close to where it's relevant as possible". https://kentcdodds.com/blog/colocation . Feature-Sliced Design adds seven named layers and says not to switch if the present structure works. https://feature-sliced.design/docs/get-started/overview
- JUDGMENT: the packages already are bulletproof-react's features with a stronger wall. Do not adopt Feature-Sliced Design. Fix the drift instead:
  - Hooks sit in four places: `src/` (billing, stories, story-play), `src/components/` (admin, authn), `src/hooks/` (story-workbench), `src/live/` (story-play). The rule says `hooks/` "when more than two", so stories (5) and story-play (5 at root) break it.
  - `live/` is not a listed kind.
  - `queries.ts` is absent in billing: requests live inside its hooks.
- Recommended single shape: `screens/`, `components/`, `hooks/` (**always**, even for one), `server/`, and at root only `queries.ts`, `wire.ts`, `index.ts` and topic files. A threshold is what created the drift.
- Enforce: the ESLint config can refuse `**/src/**/use-*.ts` outside `hooks/` with a `no-restricted-syntax` `Program` selector on those globs; dependency-cruiser (installed, `no-cycle` present) can do the same.

### 1.17 Barrels: one `index.ts` per package entry, none inside

- FACT: internal barrels cause cycles and slow startup (11k to 3.5k modules in one Next project); a library's single public entry is the exception. https://tkdodo.eu/blog/please-stop-using-barrel-files
- The rule fits (`index.ts`, `server/index.ts`) but does not say "no other barrel, and no file imports its own package's index". Add it. Enforce with the existing "curated entry points" syntax rule or dependency-cruiser.

### 1.18 Lint: what to change

Already on: @eslint-react `strict-type-checked`, react-hooks `recommended-latest`.

| Rule, off today                                                                                                                   | Measured                         | Advice                                      |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------- |
| `react-hooks/no-deriving-state-in-effects`                                                                                        | 0                                | Turn on                                     |
| `@eslint-react/no-duplicate-key`, `no-implicit-key`, `no-implicit-ref`                                                            | 0                                | Turn on                                     |
| `@eslint-react/dom-no-unknown-property`, `dom-no-string-style-prop`                                                               | 0                                | Skip: TypeScript reports these              |
| `@eslint-react/no-missing-context-display-name`                                                                                   | 1                                | Skip or fix one line; small DevTools gain   |
| `@eslint-react/no-implicit-children`                                                                                              | 11, listed ones in design-system | Skip: normal for thin wrappers              |
| `react-hooks/exhaustive-effect-dependencies`, `memo-dependencies`, `capitalized-calls`, `invariant`, `syntax`, `rule-suppression` | 0                                | Skip: undocumented, compiler internals      |
| `react-hooks/todo`                                                                                                                | 2                                | Skip; useful once, when trying the compiler |
| `@eslint-react/globals`, `immutability`, `refs`                                                                                   | not run                          | Leave off: react-hooks owns them            |

`react-hooks/component-hook-factories` is still in the docs but marked deprecated in the installed 7.1.1. Sources: https://react.dev/reference/eslint-plugin-react-hooks , https://eslint-react.xyz/docs/rules/overview

## 2. Outdated, wrong or vague in the current rule

1. **"Props are a `type <Name>Props`" is contradicted by lint and code.** `@typescript-eslint/consistent-type-definitions` is on with its default (`interface`), and all 25 exported props types are interfaces. Write "`interface <Name>Props`, exported only when used elsewhere". Also choose one inline style: 78 uses of `Readonly<{…}>` beside plain `}: {`. Drop `Readonly`: `react-hooks/immutability` already refuses prop mutation.
2. **Form row recommends "`<form action>` + `useActionState` for simple forms".** Nothing uses it and it conflicts with "server data mutates through TanStack Query" (1.9). Replace with: controlled fields or `FormData`, `onSubmit`, `useMutation`.
3. **"`hooks/` (when more than two)"** produced four layouts (1.16).
4. **Enforcement notes are stale.** They say the React rules apply to `apps/web` and `packages/web/authn`; the config applies them to all browser code. "Lint-enforced in `apps/web`; extend the same…" needs the same check.
5. **"No silent `null` for errors", "accept `className` … where it makes sense", "prefer composition"** give no test. Suggested: a feature component takes `className` only when a parent has to place it; a third boolean that changes appearance means a variant or a slot.
6. **The TanStack Query bullet is one very long paragraph** mixing keys, cache scope, retries and paid commands. The most safety-critical text is the hardest to read. Split it.

## 3. Topics nobody asked about

- **`<Activity>`** (19.2) keeps hidden UI's state and DOM, and unmounts its effects. https://react.dev/reference/react/Activity . Possible fit: side panels and tabs whose draft must survive. Consequence worth testing: hidden means effects _re-run_ on return, so any "once on mount" logic repeats. Next may also hide pages this way when Cache Components is on; I did not verify that for this configuration.
- **`<ViewTransition>`** (stable 19.3) is decoration. Not now; if ever, behind `prefers-reduced-motion`. https://react.dev/blog/2026/09/09/react-19-3
- **`use(browser())`** (19.3) opts a component out of server rendering properly. It is the approved replacement for `typeof window` checks and "mounted" flags. Same source.
- **Effects run twice in Strict Mode during hydration too** (19.3): development will now expose effects that send something once per mount. Same source.
- **No Suspense in the code** (0 `<Suspense>` or `useSuspenseQuery`; four `loading.tsx`). Consistent, so state it as the decision: `useQuery` with explicit states in the client, `loading.tsx` or `<Suspense>` for server reads. Otherwise a second loading style will arrive by accident.
- **Hydration mismatches** (dates, locale, random values in render) have no rule. `purity` catches `Date.now()` and `Math.random()`, not locale or timezone formatting. The admin package has a `LocalTime` component; make one such component the only way to show a local time.
- **Third-party compatibility:** the rule names React Hook Form. FACT: its `watch` breaks memoization assumptions; use `useWatch`. https://react.dev/reference/eslint-plugin-react-hooks/lints/incompatible-library

**Not verified:** a compiled build and its time; whether the "Try again" defect reproduces; Next's use of Activity here. A first whole-tree lint run ran out of memory; the counts come from per-package runs.
