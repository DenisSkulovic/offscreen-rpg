# W6-09 | Proof

All NOT RUN at planning. Provider-free; MSW stands in for the API in component tests.

| Gate                | Before | Content                                                                                                                                                                                 |
| ------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G01 source          | Join   | `@offscreen/stories-web`, `@offscreen/story-play-web`, `@offscreen/authn-web` and `apps/web`: typecheck, lint (including the server-import restriction), Vitest suites and `next build` |
| G02 component cases | Join   | The cases below                                                                                                                                                                         |
| G03 browser         | W6-11  | FSX §10 browser rows, LWP §13 browser rows; harness pending (SOURCE-MAP G2)                                                                                                             |

## G02 cases

- **Draft and return:**
  - the prompt survives the OAuth round trip in `sessionStorage`;
  - an external, protocol-relative, backslash or encoded `returnTo` is dropped.
- **Home:** verified empty, partial failure, exactly one story, and several stories, matching FSX §10 row 3.
- **Quote and Begin:**
  - a stale quote response is ignored;
  - an edit clears the consent;
  - a double click sends one PUT;
  - an insufficient allowance shows 402 with the draft kept;
  - `sessionStorage` unavailable fails closed before any PUT.
- **Lost acknowledgement:**
  - a dropped PUT response leads to one status GET and **Check status**, with no second PUT;
  - `launch_unknown` before `certainAfter` keeps Begin disabled;
  - `launch_not_admitted` clears the pointer.
- **Owner scope:**
  - re-login, then a soft navigation remounts the scope, and an MSW spy records no request with the old tag;
  - 409 `web_owner_changed` clears the cache and never replays;
  - no capability `-web` package imports another capability `-web` package or `OwnerScope` (lint).
- **Now:**
  - a two-tab race gives the loser 409, and the old passage stays;
  - a stale choice refreshes;
  - a 404 watermark drops a late response;
  - an earlier request resolving after a later one is not applied (request sequence), and an equal `version` causes no re-render;
  - Retry is shown only when offered;
  - **Read new passage** moves focus once.
- **Live:**
  - a wrong `ready` closes the stream;
  - a transport error leads to one GET;
  - polling only for acknowledged admitted work, stopping when terminal or hidden.
- **Accessibility (component level):**
  - the textarea and choices are reachable by role and label;
  - the live region announces transitions only.
