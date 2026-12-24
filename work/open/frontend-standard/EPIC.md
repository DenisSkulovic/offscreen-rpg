# Frontend standard | the web code follows one conventional, enforced shape

**State:** In progress
**Selected by:** owner, 2026-12-24

The owner asked on 2026-12-24 to study current practice in depth, strengthen the rules and standards for everything frontend and its interaction with the backend, and improve the code to match: conventional patterns, hooks, state, queries and caching, readable syntax, folder and file structure, harmonization, better use of the design system, and the topics a person who is not a frontend expert would not know to ask about.

## Outcome

Opening any web package, an engineer finds the same folders, the same way to read data, send a command, show loading and failure, and place a page. The [web rules](../../../.agents/rules/stack-web.md) state that shape in short checkable sentences, and lint refuses what it can judge. Product behavior and contracts change only where a requirement is changed first.

## Why

Five studies of current practice were compared with our source on 2026-12-24. They are dated inputs, not rules: [server state and the contract](evidence/server-state-and-contract.md), [Next](evidence/next-app-router.md), [React](evidence/react.md), [design system and forms](evidence/design-system-and-forms.md), [other concerns](evidence/other-concerns.md). The base is sound: one transport, answers parsed by schema, no replay of paid commands, strict lint, real-browser component tests. What they found:

- **The same decision taken many times.** 16 page frames, two title sizes, links styled by hand in 17 files, four versions of "could not be read", three copies of the retry function, hooks in four kinds of place.
- **Conventions never written down, or written wrongly.** The rule's own query example fails our lint; its form advice does not fit a separate API; it forbids the shared parts whose absence causes the copies.
- **Real defects.** "Try again" read nothing again (fixed in FE-01). A date rendered on the server can differ from the browser's. A live stream refused once never reopens. A button that disables itself drops keyboard focus.
- **Topics nobody owned.** JavaScript weight, headings and landmarks, story text in other languages, browser policy, releases while tabs are open, dependency advisories.

## Issues

| Issue                                        | Outcome                                                                                                                                                                                                                          | Depends on                 |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| [FE-01](fe-01-next-upgrade/ISSUE.md)         | **Done.** Published frontend advisories closed; "Try again" recovers; no unused image optimizer                                                                                                                                  | none                       |
| [FE-02](fe-02-web-rules/ISSUE.md)            | **Done.** The web rules say the target shape, in short sentences, split by the question a reader has; their errors are gone                                                                                                      | none                       |
| [FE-03](fe-03-web-lint/ISSUE.md)             | **Done.** Lint and formatting enforce what they can judge and the code already meets (tooling issue: changes quality controls)                                                                                                   | FE-02                      |
| [FE-04](fe-04-shared-parts/ISSUE.md)         | **Done.** The design system has the missing shared parts: page, page header, links, loading, read failure, local time, pending and wrapping buttons                                                                              | FE-02                      |
| [FE-05](fe-05-query-policy/ISSUE.md)         | **Done.** Freshness, retry and network behavior are set once, on the client of the session scope (AW-20); the retry rule and the type of a command's `meta` exist once                                                           | FE-02                      |
| [FE-06](fe-06-shell/ISSUE.md)                | **Done.** Shell: error and loading states inside the signed-in layout, skip link, page metadata, missing headers, a release that old tabs survive, early browser errors, an accessibility check that sees headings and landmarks | FE-04                      |
| FE-07                                        | Each route sends measurably less JavaScript, and a budget keeps it so                                                                                                                                                            | FE-04                      |
| [FE-08](fe-08-billing-authn/ISSUE.md)        | **Done.** Billing and authn follow the rules, and set the shape the other conversions copy                                                                                                                                       | FE-04, FE-05               |
| [FE-09](fe-09-stories/ISSUE.md)              | **Done.** Stories follows the rules, in the shape of FE-08                                                                                                                                                                       | FE-04, FE-05, FE-15, FE-16 |
| [FE-10](fe-10-story-play/ISSUE.md)           | **Done.** Story Play follows the rules, in the shape of FE-08                                                                                                                                                                    | FE-04, FE-05, FE-15, FE-16 |
| [FE-11](fe-11-library/ISSUE.md)              | **Done.** Library follows the rules, in the shape of FE-08                                                                                                                                                                       | FE-04, FE-05, FE-15, FE-16 |
| [FE-12](fe-12-admin/ISSUE.md)                | **Done.** Admin follows the rules, in the shape of FE-08; one press changes an account once                                                                                                                                      | FE-04, FE-05, FE-15, FE-16 |
| FE-13                                        | Story Workbench follows the rules, in the shape of FE-08                                                                                                                                                                         | FE-04, FE-05, FE-15, FE-16 |
| FE-14                                        | The remaining lint rules are on, since every package meets them (tooling issue)                                                                                                                                                  | FE-08 to FE-13             |
| [FE-15](fe-15-linked-fields/ISSUE.md)        | **Done.** Field links its own label, help and error (DS-33 changes first)                                                                                                                                                        | FE-04                      |
| [FE-16](fe-16-refusals-and-streams/ISSUE.md) | **Done.** Refusal tables are typed by the codes of the contract; reading on a click exists once; a refused event stream reopens; workbench reads are not repeated on reconnect                                                   | FE-05                      |
| FE-17                                        | **Next.** The button for a further page, the warning before leaving, and a retry that keeps focus exist once and are used by every package                                                                                       | FE-08 to FE-12             |

A conversion keeps behavior unless its package's requirements change first. FE-02 lands before any conversion, so no package is converted twice.

## Owner decisions

| Decision                                                                                                                                                                                    | Recommendation                                                                                         | Needed by                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| Whether the browser ignores fields it does not know in an answer. Today one added field breaks every open tab until it reloads. The privacy requirement asks for "a strict public schema"   | Yes, together with the API removing unlisted fields before it answers, so nothing private can slip out | the first added field after release |
| Whether the API names a story's language, so a screen reader pronounces it correctly                                                                                                        | Yes; until then the direction of the text alone is set                                                 | FE-10                               |
| A minimum height of 44 px for the main controls on touch screens                                                                                                                            | Yes; 24 px remains the floor elsewhere                                                                 | FE-04                               |
| Where a refusal of a story command and the step's progress stand. They are below the options, so nothing moves while someone reads; with long options on a phone they may be off the screen | Keep them below, and look at it on a phone                                                             | No date; FE-10 is built this way    |

## Routed elsewhere

| Finding                                                                                                                                                                                             | Owner                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Advisories in server-side dependencies, and no check that reports new ones                                                                                                                          | [Repository health](../repository-health/EPIC.md)                                     |
| HSTS, HTTP/2 and unbuffered streams at the release gateway                                                                                                                                          | The release gateway in [infrastructure](../../../infra/README.md)                     |
| Drafts of a Story Prompt saved on the server (STW-35, not built)                                                                                                                                    | [Stories web](../../../packages/web/stories/REQUIREMENTS.md)                          |
| Next 17: Cache Components on by default, in conflict with the nonce policy                                                                                                                          | Its own issue when Next 17 is released                                                |
| The dependency rule `testing-subpath-test-only` does not guard a source-only `./testing` export                                                                                                     | Tooling, FE-14                                                                        |
| The dashboard panel "Web 5xx and aborted requests" (`infra/platform/observability/dashboards/shared/overview.json`) misses a page that fails after its layout was sent, since its status is 200     | [Observability](../../../infra/platform/observability/README.md)                      |
| With telemetry export off, such a failure leaves no record (WEB-42), since the failure is joined to its request by a trace identifier                                                               | [Web](../../../apps/web/README.md#known-gaps)                                         |
| Sign-out from an old tab ends whichever session the browser holds, because Better Auth's sign-out does not compare the owner tag                                                                    | [Authn](../../../packages/platform/authn/REQUIREMENTS.md) (API side)                  |
| The text of a document does not follow its own direction: its lines and paragraphs carry no `dir`                                                                                                   | [Document viewer](../../../packages/web/document-viewer/REQUIREMENTS.md)              |
| The cursor of a story's document list is a document's path, which the Storyteller wrote, so it stands in the address of a read and in any log of addresses                                          | [Story Play](../../../packages/domain/story-play/REQUIREMENTS.md)                     |
| `GET /api/admin/me` answered 503 once in a local end-to-end run while Control's pages read concurrently, and not in the runs since; the cause is not established, since no log of that run was kept | [API](../../../apps/api/REQUIREMENTS.md)                                              |
| A limit's draft is emptied when another version of the limit arrives (ADW-22); keeping what was typed and dropping only the confirmation would be better                                            | [Admin web](../../../packages/web/admin/REQUIREMENTS.md), its own requirements change |

## Acceptance

The owner opens two packages cold and finds the same shape in both. Every rule marked as enforced has a refused case. The browser journeys pass on `main` after each landing.
