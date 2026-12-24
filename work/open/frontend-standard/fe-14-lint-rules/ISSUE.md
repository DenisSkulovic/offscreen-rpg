# FE-14 | The remaining lint rules are on, since every package meets them

**Type:** Improvement
**State:** In verification
**Blocked:** no
**Parent:** [Frontend standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/FE-14-lint-rules`
**Selected by:** owner, 2026-12-24, with the epic, as its tooling issue

## Outcome

A sentence of the three web rule files that a tool can check simply is checked: a change that breaks it is refused by the ordinary lint, and each refusal has a refused case.

## Requirements

- **Kind of change:** maintenance of the checks. No product behavior changes.
- **Requirements built to:** strict checking and no hidden debt in the [engineering environment](../../../../docs/system/engineering-environment.md); the sentences of [stack web](../../../../.agents/rules/stack-web.md), [web data](../../../../.agents/rules/web-data.md) and [web interface](../../../../.agents/rules/web-interface.md) named below; AW-16 and WEB-60 for the two files that move.
- **Open questions:** none.

## Scope

- **In scope:** `eslint.config.mjs`, `.dependency-cruiser.cjs`, the unit-spec check of `check-trace-specs.ts`, the refused cases, and the few places in the web code that a rule found.
- **Out of scope:** the server packages (FE-18 works there), new plugins and dependencies, and rules that need judgment.
- **Removed or replaced:** the file kind `*.styles.ts` with its one file, its lint block and its exemption from having a spec.

## Which sentences a tool checks

Violations are counted on the base `f0e81ecbca`, in production code unless a spec is named, by running the candidate over `apps/web` and the ten web packages.

### Taken

| Sentence                                                                               | Check                                                                                                  | Violations                | False alarms                                                             |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------ |
| Every request goes through `web-http`; a stream carries hints                          | `no-restricted-globals` and `no-restricted-properties`, which know a local variable from the browser's | 2, both stated exceptions | None: a global is a global                                               |
| Warn before leaving in one way; never `unload`                                         | The same rule for `confirm`, `alert`, `prompt`; the event names by syntax                              | 0                         | None found                                                               |
| A control comes from the design system                                                 | Syntax: the raw element                                                                                | 0                         | None                                                                     |
| A form has `noValidate`; a link is never a `Button`                                    | Syntax                                                                                                 | 0                         | None found                                                               |
| An instant is shown only through the shared component                                  | Syntax: `toLocale…String`, `Intl.DateTimeFormat`                                                       | 0                         | A number formatted with an explicit language; use `Intl.NumberFormat`    |
| Decide by `code`, never by `title` or `detail`                                         | Syntax, on an object named `problem`                                                                   | 0                         | None found; another name escapes it                                      |
| Do not memoize by hand                                                                 | Syntax: the import                                                                                     | 0                         | The three allowed cases, which state their reason on the line            |
| Function declarations; props without `Readonly`                                        | Syntax                                                                                                 | 0 and 4                   | None found                                                               |
| No `z-index` in features; brackets only for grids and viewport sizes; logical sides    | `better-tailwindcss/no-restricted-classes`                                                             | 0, 0 and 3                | `left-*` and `right-*` are left out: centering uses them                 |
| An effect, a command and a hook stand in `hooks/`                                      | Syntax, in the feature packages                                                                        | 1                         | The design system is left out: it keeps the shape of its registry source |
| A topic file uses neither React nor Next; `index.ts` holds only exports; `server-only` | Syntax, by the file's place                                                                            | 0                         | None                                                                     |
| `PageProps`; host imports through `@/`; `error.tsx` recovers with `retry()`            | Syntax, by the file's place                                                                            | 0, 5 and 0                | A `.dev` page, for which Next generates no type, is left out by its name |
| No file imports its own package's entry, and no second barrel                          | dependency-cruiser                                                                                     | 0                         | None                                                                     |
| `testing/` is only for tests                                                           | dependency-cruiser: `testing-subpath-test-only` also reads an export of source                         | 0                         | None                                                                     |
| Never disable the dependency rule                                                      | `no-restricted-disable`                                                                                | 0                         | None                                                                     |
| Act with `user-event`; test reads through a client, never `queryFn`                    | `testing-library/prefer-user-event`; syntax in specs                                                   | 1 and 0                   | None found                                                               |
| Fonts through `next/font/local`                                                        | `no-restricted-imports`                                                                                | 0                         | None                                                                     |

Already checked before this issue: a query key typed again and an inline query (`prefer-query-options`), `use(Context)`, `ref` as a prop and `<Context value>` (the React preset), default exports, nested ternaries, and deep imports, which do not resolve past a package's `exports`.

### Left to review

| Sentence                                                                                                                                                           | Measured                                     | Why it is left                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A text link has one component (`next/link` with its own class names)                                                                                               | 3 links on two public pages                  | FE-06 and FE-07 left these pages without the design system on purpose, and the change would be visible. `next/link` itself stands inside `TextLink` 20 times |
| A failed first read goes through `FirstRead`                                                                                                                       | 13 files use `ReadFailure`, all for a reason | The sample of the rule itself uses `ReadFailure` for a failed refresh; the two cases differ in meaning, not in syntax                                        |
| Old rows are not shown when a failed page is tried again (`isPlaceholderData`)                                                                                     | 2 lists, both right                          | The wrong form is a missing condition; a check would demand a name, not the behavior                                                                         |
| `initialData` only for a value already in the browser; a default is not repeated                                                                                   | 1 use, allowed; 0 repeated                   | Whether the value was in the browser is not visible in the syntax, and a repeated default is a number or a name that is right elsewhere                      |
| A local boolean reads `is`, `has` or `can`                                                                                                                         | 32 names                                     | Many are participles that read well (`done`, `aborted`, `lost`); renaming needs judgment and finds no defect                                                 |
| All sizes as logical classes (`enforce-logical-properties`)                                                                                                        | 97                                           | It also renames `h-*` and `w-*`, which the rule does not ask for                                                                                             |
| `userEvent.setup()` before each action (`prefer-user-event-setup`)                                                                                                 | 132 in specs                                 | No sentence asks for it                                                                                                                                      |
| HTTP answered by MSW; no `vi.mock`                                                                                                                                 | 60 stubs and 44 mocks in specs               | Most stub something other than HTTP, or stand in for Next's modules; which is which needs reading                                                            |
| Browser storage: one module, parsed by a schema                                                                                                                    | 9 uses in 3 modules, all parsed              | A check sees the call, not whether the value is parsed                                                                                                       |
| Snapshots of large trees                                                                                                                                           | 0                                            | The sentence allows a small one                                                                                                                              |
| Every page has `loading.tsx`, a title, one `main` and `h1`; private layouts are not indexed                                                                        | Not counted                                  | The presence of a file or a heading across files is no lint question; the browser's accessibility check and the page specs judge the result                  |
| Order in a file, one exported component, names of props and handlers, exclusive states, parsers, prefetch, skeletons, wording, confirmation, logical reading order | Not counted                                  | They ask for meaning, or a check would need its own plugin                                                                                                   |

`*.styles.ts` does not earn its place. A class string used twice becomes a component, so the one file is now `header-link.tsx`, and the kind is gone from the rules, the lint and the spec check.

## Specification impact

| Specification | Disposition | Evidence or decision                                                                                                                                                                  |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior changes                                                                                                                                                                   |
| System        | Unchanged   | The strict-checking statement already asks for this                                                                                                                                   |
| Component     | Changed     | File lists of [Web](../../../../apps/web/REQUIREMENTS.md) and [Authn web](../../../../packages/web/authn/REQUIREMENTS.md); no statement                                               |
| Related pages | Changed     | [Stack web](../../../../.agents/rules/stack-web.md#enforcement), the list of what is enforced; [testing](../../../../.agents/rules/testing.md#where-a-test-file-sits), a kind removed |

## Verification plan

- **Acceptance criteria:** each new refusal has a refused case, seen to fail first; the place that owns the mechanism is accepted; no allowance is added and no rule is weakened.
- **Checks and verification points:** the `lint-rules` and `check-trace-specs` integration tests; lint and types of `apps/web` and every web package, unit tests of the two changed ones and the others touched; `pnpm lint:deps`, `pnpm check:structure` with the control change declared, `pnpm docs:check`; the time of lint before and after.

## Footprint

| Lines                     | Expected added | Expected removed | Actual added | Actual removed |
| ------------------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code              | 60             | 60               | 68           | 52             |
| Lint and dependency rules | 250            | 20               | 269          | 16             |
| Tests                     | 350            | 30               | 410          | 38             |

## Progress

Built; an independent review of the control change is next. Three files of quality control changed: `eslint.config.mjs`, `.dependency-cruiser.cjs` and `scripts/repo-tools/check-trace-specs.ts` (the gate lists the first two). No rule was weakened: the only lines removed from them served `*.styles.ts`. A tip commit carries `Quality-controls: declared`.

Two exceptions stand in the code with their reason. `apps/web/src/server/session.ts` calls `fetch` and sends the cookie itself, because the transport requires the owner tag that this read is there to learn; the sentence of web data that names the transport as the only place cookies travel does not say so. `use-dev-events.ts` asks whether the browser has `EventSource` (SWB-9).

The rules for hooks, effects and commands do not cover the design system, whose components keep the shape of their registry source (`table.tsx` and `defect-notice.tsx` hold their own), nor `apps/web`, which has no `hooks/`.

## Verification record

| Check                                                                         | Result                                                                                                                                                    |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Red run on the unchanged configuration                                        | FAIL as intended: 39 refused cases, the dependency case, the styles file without a spec, and the specs of the two new files; the 14 accepted cases passed |
| `lint-rules` and `check-trace-specs` integration tests                        | PASS (95)                                                                                                                                                 |
| Lint of `apps/web` and the ten web packages                                   | 15 violations before the fixes, PASS after                                                                                                                |
| Types of `apps/web` and the ten web packages                                  | PASS                                                                                                                                                      |
| Unit tests of `apps/web`, authn, library, document-viewer and story-workbench | PASS (288, 85, 106, 23, 140)                                                                                                                              |
| Time of lint, median of three runs in turn, base then new                     | `apps/web` 8.4 s and 8.5 s; library 5.0 s and 5.1 s; the same memory                                                                                      |
| `pnpm lint:deps`, `pnpm lint:root`, `pnpm typecheck:root`                     | PASS                                                                                                                                                      |
| `pnpm check:structure` with the control change allowed, `pnpm docs:check`     | @GATE                                                                                                                                                     |
| End-to-end and browser tests                                                  | NOT RUN: no behavior changed, and CI runs them after landing                                                                                              |
