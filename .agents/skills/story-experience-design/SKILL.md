---
name: story-experience-design
description: 'Use when designing or reviewing what a participant-facing screen or narrative interaction shows and lets the participant do, in every state, against the product specification. Not for a CSS fix, visual style (ui-art-direction) or React code (frontend-engineering).'
metadata:
  part: project
---

# Story experience design

**Trigger:** New or changed story play, story creation, return/chronology, status, waiting, resolution or recovery UI; or a participant says the experience feels like debugging a backend. This skill produces a **focused UI contract and acceptance scenario**; implementation belongs in a separate implementation issue.

## Ground the screen in the actual product

Read only the relevant portions of the affected page under `docs/product/experience/`, `docs/product/story/options-and-choices.md`, `docs/product/policies/responsiveness.md` and the Story Play requirements in `packages/domain/story-play/`. Routes are in `apps/web/app/` and screens in `packages/web/*`; use `docs/README.md` to find the actual owners.

The intended UI is a place to **inhabit a character's situation**. A current scene and the available interaction lead; possessions, mechanics, event history and developer traces are secondary unless the participant explicitly opens them. A debug state machine is not a participant-first hierarchy, and the screen keeps the engine's [creative neutrality](../../../docs/product/foundations/vision.md#the-engine-is-creatively-unopinionated): quiet life is not pushed into escalation.

**Never invent state authority:** UI reads public server projections, submits authorized commands, and shows genuine pending/settled/blocked states. An offered choice can be narrative, a finite mechanical action or an extended activity. Prose never settles mechanics ([rules are not overridden by prose](../../../docs/product/foundations/vision.md#rules-the-story-enables-are-not-overridden-by-prose)), and a generated candidate is not a published passage ([role and authority](../../../docs/product/storyteller/role-and-authority.md#what-the-storyteller-never-decides)).

## Design against concrete state paths

Choose the smallest relevant subset from this experience matrix:

| State or journey                        | Participant must understand                                                       | False impression to prevent                                              |
| --------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| First visit / no stories                | What Storyhand promises; how to create a premise                                  | An enormous rules dashboard before seeing the experience                 |
| Opening review / Start                  | Which beginning, choices and profile are being accepted                           | A preview that has already altered live canon                            |
| Current scene / menu                    | What's happening, what is known and what can be chosen                            | Identical options or hidden outcomes leaked as public fact               |
| Accepted timed work                     | The commitment, progress and when its result becomes real                         | Progress or rewards already earned at selection                          |
| Generation pending / failed / uncertain | Whether the choice was accepted, what is saved, what can be retried               | Refresh triggers a paid retry; failed narration undoes settled mechanics |
| Return after absence                    | A concise recap, meaningful changes, present situation and required next decision | Hundreds of equal-weight activity ticks or invented autonomous decisions |
| Pause / quiet interval                  | Whether the world is held, advancing or waiting for permission                    | An idle menu quietly spending story time or money                        |

For the chosen screen, specify visual/reading order, primary action, secondary disclosures, empty/loading/blocked states, keyboard/focus/a11y expectations and one narrow/mobile contrast. A map/image is optional and must not delay play or expose unseen world knowledge. Different profiles can be quiet, comic or eerie; don't impose one artistic mood at engine level.

## Output and review

Return a **screen contract** with: (1) user intent, (2) primary hierarchy, (3) state-to-copy/action table for only affected states, (4) specific source/components to adjust, (5) one representative offline fixture journey and one human visual/interaction question. A developer receives these links and the selected issue, **not** a pasted copy of every product/technical document.

Review screenshots/actual browser behavior only when available and explicitly exercised. Do not claim visual acceptance from reading TSX. Keep Storyteller inference disabled unless separately authorized. If an aesthetic idea conflicts with a story, time or persistence contract, flag it to the designer instead of silently changing mechanics.
