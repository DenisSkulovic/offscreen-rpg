# Oxlint trial, 2026-12-25

Question: can Oxlint 1.99.0, with the type engine `oxlint-tsgolint` 7.1.2000, replace ESLint without a serious loss?

Method: the whole of `eslint.config.mjs` was translated block by block. Rules Oxlint has run natively; the other 230 run as the same ESLint plugins, loaded through Oxlint's JavaScript plugins.

## What was compared

| Comparison                                             | Result                                                                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The 173 cases of `lint-rules` and `lint-server-form`   | 171 pass. One needs type information (`no-implicit-key`). In the other, a comment that ESLint would obey is ignored, so the rule stays on                          |
| All server code with the server form on for every unit | 7,539 lines found by both, 30 only by ESLint, 40 only by Oxlint. No file has fewer findings of any rule in Oxlint, so the 30 are the same findings at another line |
| Four files with planted mistakes, which 142 rules find | Oxlint misses 5 rules                                                                                                                                              |
| The code as it is                                      | 22 findings that ESLint does not make                                                                                                                              |

## Rules that are lost, and what replaces them

| Rule                                               | What it finds                             | Weight | Replacement, tried                                                           |
| -------------------------------------------------- | ----------------------------------------- | ------ | ---------------------------------------------------------------------------- |
| `@eslint-react/no-leaked-conditional-rendering`    | `{count && <b/>}` shows a 0 on the screen | Real   | `strict-boolean-expressions` for numbers: finds it, and 3 places in our code |
| `sonarjs/no-ignored-return`                        | `list.map(...)` whose result nobody uses  | Real   | A selector with the names of such methods: finds it, no false finding        |
| `sonarjs/no-commented-code`                        | Code left in a comment                    | Small  | The same rule, given its parser by a small adapter                           |
| `@eslint-react/no-unused-props`                    | A declared prop that is never read        | Small  | None. A prop that is taken but unused is still found                         |
| `@eslint-react/no-implicit-key`, `no-implicit-ref` | A `key` or `ref` hidden in spread props   | Small  | None                                                                         |
| `@tanstack/query/no-void-query-fn`                 | A query function that returns nothing     | Small  | None                                                                         |

## What the move also needs

- `apps/api` and `packages/domain/content-packages`: `noEmit` in `tsconfig.json`, off in the build. `apps/web`: without `baseUrl`. Otherwise the type rules skip those projects.
- A text check that refuses `oxlint-disable` comments, which the ban on `eslint-disable` does not see.
- Plugins under other names (`import-js`), so the 14 `eslint-disable` comments need a look.
- ESLint stays installed: the plugins need it, and the structure gate counts complexity with it.

## Time and memory

| Run                                     | ESLint                                | Oxlint         |
| --------------------------------------- | ------------------------------------- | -------------- |
| All server code, server form everywhere | 47 s, package by package, 3 at a time | 8 s, 1.1 GB    |
| Web code                                | 45 s, 5.3 GB                          | 6.9 s, 1.4 GB  |
| Ten files                               | 4.2 s                                 | 1.8 s          |
| One file                                | 3.8 s                                 | 1.6 s          |
| The whole repository                    | out of memory in 4 parallel runs      | 13.7 s, 1.9 GB |

## Risks

- Oxlint calls its JavaScript plugins alpha: an upgrade can break them. The 173 cases would show it.
- The type engine follows TypeScript 7 and the repository compiles with 5.9. Two extra findings came from that.

## Not checked

Playwright, Tailwind and accessibility rules that the planted files did not trigger; the hooks, Turborepo and CI with Oxlint in them; the editor.
