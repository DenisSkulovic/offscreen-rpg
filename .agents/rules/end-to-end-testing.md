# End-to-end testing | one behavior, reached by shortcuts

**Owns:** what an end-to-end case may prove, how it gets to its starting point, its helpers, its time and how it waits. **Does not own:** which kind of test a case must be ([testing](testing.md)) or when suites run ([verification](verification.md)).

An end-to-end case drives a real browser against the whole running application with a scripted model. It is the most expensive proof we have, so there are few, each proves one thing, and each spends its time on that thing.

## What belongs here

A case belongs here only when it fails for a reason no smaller test can see: a person's critical journey, or a behavior that needs the browser, web server, API, Worker and database **together**.

| The case is about                                                             | It is                                                                      |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| What one screen shows for an answer, an error, a delay or a stale response    | A screen spec, with the network answered by MSW                            |
| Layout, contrast, focus and keyboard of a component                           | A Storybook story, which runs in a real browser                            |
| Statuses, headers, refusals and permissions of a route                        | An API integration test                                                    |
| Whether a process starts or refuses its settings; a launcher; database grants | An integration test of that process, script or grant                       |
| A process killed or restarted under a request                                 | An integration test of that process, unless a person's screen is the point |
| A whole page with real data at 320 px, at 200 % zoom and by keyboard          | End-to-end, one case for each page and size                                |
| A session that ends or changes; starting, reading and continuing a story      | End-to-end                                                                 |

## One behavior for each case

- **The title names one behavior** a person would recognize. "And" between two outcomes is two cases.
- **One arrangement, one action or short chain of actions, then every assertion that behavior deserves.** Several assertions about one outcome belong together; splitting them repeats the setup and proves nothing more.
- **Longer journeys are few and named.** At most one for each critical journey, in `e2e/journeys/`. It proves that the steps connect, and does not repeat the details its steps' cases prove.
- **Every case has its row in the [list of what is proven](../../apps/web/e2e/README.md),** beside the product page it serves. The list also names what is not proven yet, which is where to look for the next case; the coverage report only shows code no case ran.
- **A case never needs another case.** It runs alone, in any order and beside any other. No serial groups, no data left for the next case.

## Shortcuts to the starting point

**Only the behavior under test goes through the interface.** Everything before it is arranged by a shortcut, in this order of preference:

1. **The public API,** as the signed-in person: it runs the real checks and leaves the state a person would.
2. **A package's public service,** for state no route creates, such as an allowance.
3. **Never SQL into a product table.** It skips the checks and builds states that cannot exist.

- **Each case makes its own person and data.** A new signed-in account costs milliseconds, so nothing is shared between cases and nothing needs cleaning up. The sign-in screen is proven by its own specs: the provider behind it cannot be called from a test.
- **One flow is tested through the interface once;** every other case arranges its result. Starting a story is tested by the cases about starting a story.

## The helpers

The helpers are in `apps/web/e2e/fixtures/` and `apps/web/e2e/screens/`. The ones a case starts from are Playwright fixtures (`go`, `reader`, `visit`, `people`, and `control` for the operator), so it states what it needs and gets it ready. Three layers, each using only the one before it:

| Layer       | Does                                                       | Example                                                                                     |
| ----------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Arrange** | Creates state without a browser; answers what it made      | `people.signIn(context, { allowance: 'used up' })`, `arrangeStory(reader, { passages: 3 })` |
| **Go**      | Lands on one place, arranging what the caller did not give | `go.toJournal({ story })`, `go.toAccountSettings()`                                         |
| **Screen**  | Names the parts of one screen                              | `storyScreen(page).options`, `journalScreen(page).open(1)`                                  |

- **Every helper works with no arguments and takes options for what a case cares about.** A case that needs an unusual state passes it to the helper; it does not copy the helper.
- **A helper returns only when its place is ready to use,** so no case waits after it.
- **Helpers do not assert product behavior,** only that they arrived. Assertions stay in the case, where a reader looks for them.
- **A step used by two cases becomes a helper;** a step used by one stays in the case.

## Time and waiting

- **A case takes under 3 seconds** on a developer's machine and fails at 15. A journey fails at 30. No case raises its limit: find what it waits for.
- **Never wait for time.** `waitForTimeout`, `networkidle` and sleeping loops are refused. Wait for what the person would see, with an assertion that retries. For "nothing happens", control the clock (`page.clock`) or prove it in a unit test.
- **A case that waits for our own polling** has the wrong arrangement or shows a slow product. Say which.
- **Find elements as a person does:** role, label, text. No CSS or XPath.
- **Lint enforces the bans** (`eslint-plugin-playwright` in `eslint.config.mjs`): waiting for time, raw locators, conditions in a case, skipped, focused and empty cases, and assertions that do not retry.
- **Retries are off.** A case that fails sometimes is a defect in the case or the product, and is fixed or removed the same day.
- **All cases run in parallel.** One that needs the whole stack to itself is not end-to-end; see the table above.

## When a case fails

Its result carries the evidence: the trace, and what the API, the Worker and the Web server logged while it ran (the attachments in the window; `apps/web/test-results` after a terminal run; the `end-to-end-results` artifact of a CI run). Read them before you explain the failure. A case that fails once and passes again has shown a defect, in the case or in the product: find it, do not run again until it is green.

## No placeholders

A case exists when it runs. No `fixme`, no skipped case and no empty body: a missing capability is recorded in its unit's requirements as not built.

## Sources

Playwright: [best practices](https://playwright.dev/docs/best-practices), [fixtures](https://playwright.dev/docs/test-fixtures), [authentication](https://playwright.dev/docs/auth), [parallelism](https://playwright.dev/docs/test-parallel), [API testing](https://playwright.dev/docs/api-testing). [GitLab's end-to-end best practices](https://docs.gitlab.com/development/testing_guide/end_to_end/best_practices/), [Cypress best practices](https://docs.cypress.io/app/core-concepts/best-practices), [Software Engineering at Google, larger testing](https://abseil.io/resources/swe-book/html/ch14.html), [The Practical Test Pyramid](https://martinfowler.com/articles/practical-test-pyramid.html). They disagree on many short cases or fewer long ones; ours is one behavior with all its assertions. The time limits are ours.
