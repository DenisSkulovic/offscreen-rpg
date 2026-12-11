# WEBPKG-REQ-01 | The web packages have target requirement sets

**Type:** Documentation
**State:** Done, 2026-12-11. The owner settled decisions D1 to D3 and asked for the sets to be merged before conformance; squash-merged to `main`. Conformance is a separate issue per unit.
**Parent:** [Component requirements](../../../../open/component-requirements/EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 (in conversation): this chat owns every web package except the design system; write what each should be by industry convention, not what the vibecoded code does, then align tests, then the code (design-system use, state, observability, stability, UI).

## Outcome

Each web package has a `REQUIREMENTS.md` in the requirement-set shape with IDs, and its tests are titled by the IDs they prove; unbuilt statements are expected failures (`it.fails`) or todos.

| Unit                                                                               | IDs                        | Tests                                 |
| ---------------------------------------------------------------------------------- | -------------------------- | ------------------------------------- |
| [web-http](../../../../../packages/web/http/REQUIREMENTS.md)                       | WH-1 to WH-22              | 19 PASS (6 expected failures), 1 todo |
| [document-viewer](../../../../../packages/web/document-viewer/REQUIREMENTS.md)     | DV-1 to DV-14              | 14 PASS (4 expected failures), 1 todo |
| [authn-web](../../../../../packages/web/authn/REQUIREMENTS.md)                     | AW-1 to AW-26              | 50 PASS (8 expected failures), 4 todo |
| [admin-web](../../../../../packages/web/admin/REQUIREMENTS.md)                     | ADW-1 to ADW-31            | 62 PASS (4 expected failures), 2 todo |
| [library-web](../../../../../packages/web/library/REQUIREMENTS.md)                 | LW-1 to LW-20              | 10 PASS (5 expected failures), 4 todo |
| [story-workbench-web](../../../../../packages/web/story-workbench/REQUIREMENTS.md) | SWB-1 to SWB-23            | 37 PASS (1 expected failure), 5 todo  |
| [story-play-web](../../../../../packages/web/story-play/REQUIREMENTS.md)           | SPW-1 to SPW-40 (no SPW-3) | 53 PASS, 12 todo                      |
| [stories-web](../../../../../packages/web/stories/REQUIREMENTS.md)                 | STW-1 to STW-33            | 42 PASS, 10 todo                      |

## Requirements

- **Kind of change:** requirements change (specification only). Production code does not change here.
- **Sources:** the product experience pages and policies, the system concerns (identity and access, security boundaries, privacy, durability, financial integrity, observability), the [web stack conventions](../../../../../.agents/rules/stack-web.md), the providers' sets (Story Play, Stories, Admin, Authn, Usage) and the host's set ([WEB](../../../../../apps/web/REQUIREMENTS.md)).
- **Industry basis:** WCAG 2.2 AA and the WAI-ARIA APG; TanStack Query and React guidance on state ownership; OWASP unvalidated redirects (sign-in return paths); fetch-wrapper conventions (ky, ofetch: input errors apart from transport errors, status kept once headers arrive, bounded bodies); GitHub-style prefixed heading identifiers for untrusted Markdown.

## Decided by convention

| Statement                                                    | Convention                                                                                    |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| AW-5 sign-in return path                                     | Same-origin path validation (OWASP), replacing a hand-copied route list                       |
| AW-10 to AW-13 settings screen in authn-web                  | Display settings are account data owned by Authn; the account screen is their mainstream home |
| ADW-20 `not_available` and `unavailable` are "not saved"     | The Admin domain's outcomes are the authority                                                 |
| WH-5, WH-13, WH-16, WH-22                                    | Fetch-wrapper conventions above                                                               |
| DV-5 to DV-7, DV-14                                          | Native links, one heading outline, prefixed identifiers, server-renderable                    |
| LW-7, LW-8, SWB-21 selection in the URL with history entries | Stack state table: navigable state lives in the URL                                           |

## Owner decisions

Decided by the owner on 2026-12-11, in conversation:

| #   | Decision                                                                                                                                                                                                                                                                 | Where it is written                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | **No separate cost step.** Starting a story, choosing, reading on and retrying are themselves the agreement; the known maximum is shown with the control.                                                                                                                | [Charges and spending](../../../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much) (the cost-confirmation question is settled); STW-34                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| D2  | **Drafts are kept.** On the server, per account; a Story Prompt typed before sign-in stays in its tab until sign-in completes.                                                                                                                                           | [Stories](../../../../../packages/domain/stories/REQUIREMENTS.md) drafts (not built); STW-35 to STW-37                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| D3  | **A passage may offer no options, and a story may end.** With no options the participant reads on (asks for the next passage); a passage may end the story (the tale is told, the protagonist won or died), after which nothing continues but everything stays readable. | [Options and choices](../../../../../docs/product/story/options-and-choices.md#continuing-a-story), [participation](../../../../../docs/product/story/participation.md) (its conclusion question narrowed to participant-initiated endings), [reading and choosing](../../../../../docs/product/experience/reading-and-choosing.md#states) and [stories home](../../../../../docs/product/experience/stories-home.md#my-stories) (Ended state); [Story Play](../../../../../packages/domain/story-play/REQUIREMENTS.md) reading on, ending and the 0 to 4 options bound; Stories `finished`; SPW-3, SPW-41, STW-38 |

Story Play's own set is still to be rewritten in the skill's shape; these statements will not align everywhere with it until then.

## Requirements written into other units

| Unit                                                                    | Statements (not built)                                                                                                                                                               |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Web](../../../../../apps/web/REQUIREMENTS.md)                          | WEB-57: the sign-in redirect names the requested page as its return destination                                                                                                      |
| [Admin](../../../../../packages/domain/admin/REQUIREMENTS.md)           | Features: the read and command the product's features screen needs                                                                                                                   |
| [Story Play](../../../../../packages/domain/story-play/REQUIREMENTS.md) | Refusals a participant can act on (running step, live writing, daily steps with resume time, allowance); passage title and publication-time presentation; an uncertain-charge signal |

Not written, for the design-system chat: a button size with a 44 px touch target (AW-14) and option buttons that wrap long labels (SPW-38), both of which feature packages fake today with local overrides.

## Handoff

**Not built:** every statement marked `(not built)` in the eight sets.

**Cross-package findings for conformance:**

- React Hooks and TanStack Query lint rules cover only `apps/web` and authn-web; every web package but the design system is in `knip-inherited.json`.
- The owner-refusal rule is copied in three packages and the pre-admission refusal table in two (AW-22).
- Feature packages hand-roll text areas, selects, radios, checkboxes, badges and button-styled links beside the design system's primitives.
- Selection state is mirrored into the URL with `history.replaceState` in library-web and story-workbench-web.
- Query keys repeat the owner tag the scope already fences.

**Untraced tests:** stories-web's inspection opt-in, hold toggle and reference-edition tests (no set states those options for the screen yet); stories-web's `fetchHome` tests (an export with no consumer); story-workbench-web's preview-assembly test (internal); web-http's deadline-policy test. Kept, without IDs.

**Removed:** document-viewer's regex import-guard test (asserted structure; DV-13 is by inspection).

## Verification

Each unit's vitest suite, run in the issue worktree after building the providers' `dist` (Authn, Story Play, Admin, Stories, Document Collections); counts above. Web session tests 20 PASS, 1 todo (WEB-57). Browser-suite statements (reflow, target sizes) are todos until the design system's browser suite exists. No journey was run: NOT RUN.
