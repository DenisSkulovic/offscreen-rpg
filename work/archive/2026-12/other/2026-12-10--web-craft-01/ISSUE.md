# WEB-CRAFT-01 | Workbench Tailwind source and frontend conventions

**Closed 2026-12-10** in the work cleanup: no longer current work. The reason and what never passed are in the [archive index](../../README.md). The text below is the record as it stood at closure.

**State: SOURCE JOINED — ACCEPTANCE PENDING.** Compact direct Change. No Design, packet-readiness review or task DAG. The owner directed the join to `main` on 2026-12-07. An independent focused review was not performed. Not qualified. Not an architectural acceptance.

## Authority

Owner commission 2026-12-07, human-ownership frontend craftsmanship, against integration target `main`. Planner-observed baseline `9ddd560fb08946155ca75abd6eee159c794f7555` is an ancestor of the branch base. This Change does not waive UI-D01 sequencing, resume P1–P4 qualification, or authorize the excluded transport, cache, session, mutation, SSE, quote or API work.

## Baseline and custody

| Item               | Value                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| Branch base        | `origin/main` `eca77533e2bd458b2e780db237a5b59b4d68d7c3`                                         |
| Branch             | `change/web-craft-01-frontend-conventions`                                                       |
| Worktree           | `/home/dskul/projects/offscreen-rpg-web-craft-01`                                                |
| Integration target | `main`, owner-directed squash. Independent review was not performed.                             |
| Primary checkout   | Left on local `main` `bf0cf20d7` (17 commits behind `origin/main` at branch time). Not switched. |

`change/w6-10-workbench` does not edit `apps/web/app/globals.css`. No competing owner for this registration. Active web packages on the base are `authn`, `design-system`, `document-viewer`, `library`, `stories`, `story-play` and `story-workbench`. The first six already had matching `@source` entries. Only Story Workbench was missing.

## Scope

**A. Done.** `apps/web/app/globals.css` registers `packages/web/story-workbench/src`. Explicit `@source` registration is unchanged in approach. No discovery mechanism, generator or second compiler. `transpilePackages` and the existing `apps/web` dependency already named `@offscreen/story-workbench-web`.

**B. Held.** UI-D01 on this base still records P1–P4 as partial/open (current-main proof rebinding, P1, manual accessibility and MONO lint reconciliation). P5 feature adoption stays separate. PremiseField, ReferencePicker and the other named consumers were not migrated. Native selects in ProfileSelect, TemplateSelect, PublicationSelect and AttemptSelector were not touched.

**C. Preserved.** No route, server/client, session, authorization or feature-behavior edits.

**D. Done.** `.agents/rules/stack-web.md` now states the seven conventions in its existing sections, at D or A tier. The stale “E1 is the realized light-only baseline; E2 source is outstanding” sentence is replaced: light and dark palettes are landed in `theme.css`; qualification and P5 adoption remain open. `apps/web/README.md` no longer claims the Tailwind entry covers only app, authn and design-system. Design-system README already describes the landed dark palette and was left as it is.

## Proof

Native `@tailwindcss/postcss` 4.3.5 / PostCSS 8.5.34, run from `apps/web` against this worktree’s `app/globals.css`. Compared with the same entry after removing only the Workbench `@source` line.

| Compile                     |  bytes | `.max-w-5xl`                                                | `.md\:grid-cols-2` | `.underline` |
| --------------------------- | -----: | ----------------------------------------------------------- | ------------------ | ------------ |
| Workbench `@source` present | 107235 | present (`.max-w-5xl { max-width: var(--container-5xl); }`) | present            | present      |
| Workbench `@source` removed | 106923 | absent                                                      | absent             | present      |

`max-w-5xl` and `md:grid-cols-2` occur only under `packages/web/story-workbench`. `.underline` is a control from already registered source.

Prettier check PASS on `apps/web/app/globals.css`, `apps/web/README.md` and `.agents/rules/stack-web.md`. ESLint, TypeScript and `@offscreen/stories-web` tests NOT RUN: no TypeScript or feature source changed. Browser, full build, infrastructure and paid calls NOT RUN.

## Acceptance

The owner directed this join without a separate independent review. P5 remains held until foundation qualification is actually satisfied. No qualification, deployment or architectural acceptance is claimed.
