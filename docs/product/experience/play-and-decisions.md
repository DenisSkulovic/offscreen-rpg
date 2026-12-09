# Play and decisions

**Owns:** the in-story interaction surface—what the player sees, chooses, and waits on—and the reader rights that govern that surface. **Does not own:** mechanical resolution, Storyteller prose quality, or a permanent literal book layout ([Navigation and stories](navigation-and-stories.md) records the first POC book composition only).

## Main view

Center on the **actual current published situation**: the authorized title and **all source paragraphs in order**, relevant narrative circumstances, and the interaction currently available. A character's situation is a particular case, not the necessary center of every story. During a journey the UI may show **estimates**, not promised arrival; estimates change when circumstances change.

Presentation supplies optional atmosphere and must **never block** reading or choosing ([Product promises](presentation.md#product-promises)). Relevant supported subject details and earlier passages stay **accessible** without competing with the scene. **No mandatory map, character sheet, party or protagonist** is required to understand every setting. The interface must not invent a player-controlled actor merely because one is absent. The broader product horizon does not add new command kinds, actor selection or viewpoint controls to the first-playable contract.

Each currently valid option appears **exactly once** in a **coherent, reachable group**—no hidden options behind decorative chrome, no nested scroll trap, and no fixed-height leaf that clips meaningful prose or choices. If a long passage or enlarged type makes a fixed composition unsafe, the page may grow, scroll naturally, or switch to a continuous reader.

### Selected PX-D01 E1 reader

The authenticated Now surface uses an integrated flowing narrative field with exact current published paragraphs and supported choices beneath, quiet or opaque reading surfaces when needed for contrast, natural document scroll, contextual navigation and no compulsory book silhouette. The public demo retains its existing composition. Keep the last authorized committed passage readable during admitted/uncertain work, except when authoritative resource refusal removes eligibility. New accepted passage identity updates prose, choices and appearance together; same-identity refresh does not steal focus or scroll. Offer a discreet once-only **Read new passage** action with explicit heading focus, not forced scroll or auto-navigation. Journal retains its historical selection and focus while Now changes. No fabricated actor, option, progress or mechanical effect.

### Narrative-only campaign E1

The [immediate replacement milestone](../foundations/vision.md#first-playable-target) selects this narrow narrative-only direction, not activation or acceptance of the integrated player experience. Owner ratified isolated FPC-D04 E1: prepared or verbatim opening, linear continuation by the exact published offered intention, one admitted decision per scene boundary. Preserve the full supported 24,000 UTF-16 code-unit prompt/customization without truncation. Pending or uncertain work never replaces the last authorized published passage; exact receipts and history remain separate from admission. A historical offer is never executable. A terminal rejected admitted operation retains the consumed boundary; no implicit regeneration, alternative choice or silent reroll. Fictional time is not publication sequence; no mechanics, free-text continuation, player forks or multiplayer in this profile. These are selected guarantees, not a claim of actual browser activation. The explicit player recovery is selected: after a resolved failure the player may retry the same admitted work with a fresh quote and new consent, and a blocked opening is started again without regenerating its foundation ([Story Play requirements](../../../packages/domain/story-play/REQUIREMENTS.md#continuing-a-story)); its proof remains required before integrated player acceptance. [Historical D04 architecture acceptance](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/designs/open/campaign-scene-authority/OWNER-ACCEPTANCE.md); the retired package path is not a current implementation contract.

## Choosing

At a meaningful decision, offer a small set of **meaningful, distinct supported intentions**. Cautious, direct, strange, or deliberately inactive responses are allowed when they make sense. There is **no required universal count** of choices.

Selecting an option commits an intention. Show a **visible receipt** that it was received; do not leave an apparently clickable choice while its result is being prepared. Some consequences follow immediately; others begin an interval during which the player can leave.

Neither repeated clicks nor reloading should produce free rerolls, **duplicate actions**, or endless regeneration. Rate limits protect resources but must not disguise whether a meaningful action is available. The first POC uses pre-generated contextual options with no free-text gameplay intervention; free-intent paths remain explicitly deferred product design.

## Choice honesty

The Storyteller and the application authorize choices. The UI may organize and disclose them. It may not invent or remove meaningful action authority.

- The label names the **attempt**, not a promised effect.
- The current situation stays visible. Known duration, cost, interruption, and apparent risk sit with the specific choice, **without spoilers**.
- **Navigation is not action** and does not spend fictional time. A submenu does not advance the world clock.
- One command is accepted per stable intent.
- A “do nothing” control is a real wait, decline, or acceptance—not a decorative extra button.
- Do not invent a **“Use item”** option or an **“Other…”** box that executes raw text. Free-form intention stays a future mechanic.
- The player never sees **internal offer syntax** or **successor horizons** in fictional seconds.
- Density follows the decision: a short reply, a local opportunity, a costly check, and a running task are not the same large card.

## Waiting

A wait shown to the player tracks the **actual server deadline**—not fictional arrival time. **Pause and resume** appear when the interval is controllable. **Reloading does not restart** an accepted wait; an **interruption** is shown as an interruption, not success.

Agency between offered decisions needs deliberate limits so the player understands whether they can change course now and what that means. Authenticated live stories at `/play/:id` show a saved journey wait against the server deadline, including Pause/Resume when controllable.

**Clockless reading and navigation** are separate: opening settings, scrolling, inspecting Journal history, or moving among contextual surfaces does not advance fictional time. See [Time and autonomy](../gameplay/time-and-autonomy.md) for when fiction advances; this page owns only the player-facing honesty of the wait UI.

## Denied, waiting, error, lost connection, and a stale offer

Keep these states **distinct**:

- **Denied** — a blocked or unauthorized intention stays visibly not accepted.
- **Received / pending** — a received intention shows that it was received; the waiting label is not a completed world consequence.
- **Validation failure** — client or server validation rejects the intent without pretending success.
- **Provider rejection** — generation or execution refusal is not folded into fiction as if it succeeded.
- **Timeout** — hard or soft timeouts stay labeled; they are not silent success.
- **Billing uncertainty** — spend or charge ambiguity stays explicit where the product requires consent.
- **Usage unavailable** — the account's usage allowance, shared across all of the player's stories rather than held per story, or a platform limit cannot fund the next step. The intention is not shown as accepted, and the state is distinct from a generation failure or an administrative hold. A one-time allowance is never presented as one that resets. Waiting for usage and continuing automatically is intended later behavior ([deferred design](../../../work/designs/backlog/usage-exhaustion-continuation/README.md)), not current behavior.
- **Offline** — the client may be disconnected; missing connectivity is not a new outcome.
- **Stale offer** — a choice from an older situation is not the current command.

**Lost connection and uncertain submit.** The **last committed passage remains readable**. Recovery **reuses the same operation identity**—status read, not an automatic re-POST. A missing response is **not** a new success; **uncertain submit stays uncertain**.

Reloading does not resend a stale offer or turn it into a second accepted action. The reader recovers by reading the current situation and its current offers. Creation uses the same honest split in [Launch and first arrival](entry-and-onboarding.md#launch-and-first-arrival).

Command identity stays in [Choice honesty](#choice-honesty). Reader rights below own the current passage and navigation honesty.

## Terminal access is a second presentation, not a second authority

The terminal client is another way to read and choose over the **same authority** as the Web. **The Web remains the primary interface.** Terminal is a distinct input and rendering presentation over the same public StorySnapshot and command/receipt APIs.

- The same **authorized snapshot and commands** apply. Interaction responses preserve the existing frozen **operationId**, **digest**, and **expectedRevision**. After ambiguous network failure, recover the **same operation** instead of inventing a second action.
- Campaign **nested options are exploration** until an action-bearing **leaf commits**.
- Sign-in is **browser-approved one-time device pairing**. The issued bearer scope is **`player-story` only**. Copying a browser session cookie, granting Admin rights, private Writer prompts, SQL rows, provider secrets, or an **alternate fictional clock** is not acceptable.
- Machine-readable **`--json`** is **only the authorized player projection**—not staff tooling, not raw persistence.

**Evidence (kept here until a technical destination is separately selected).** `@offscreen/terminal` can list stories, launch, play, choose, inspect history, fork, and resume. **CL01** proves disposable SQL pairing and **fixture-driven** terminal play. A live browser click-through of **`/terminal/connect` is NOT RUN**. [CL01 Change](https://github.com/DenisSkulovic/offscreen-rpg/blob/8e337b2eeac313f990cd15f4e53374b700c7523d/work/changes/archive/2026-11/experience/2026-11-22--cl01-terminal-player-client/CHANGE.md).

## Reader jobs and non-negotiable outcomes

These reader rights are **permanent product promises** for in-story play. They do **not** require a literal book silhouette, POC page physics, or any one renderer layout to remain forever.

1. **Read the current situation** — current published title and full source text in order; current allowed choice, hold, or status discoverable without hunting through external chrome.
2. **Choose safely** — each valid option once in a coherent group; no clipped options, decorative traps, or forced fixed-height pages that hide meaning.
3. **Wait or recover honestly** — accepted work, pause/resume, pending narration, uncertain or failed charge, offline or stale state, and safe recovery stay truthful and operable; quieter UI is allowed, **absent** UI is not.
4. **Navigate without mutation** — Journal and contextual inspection are **read/navigation**, not live command surfaces. History does not put historical options back into the command interface.
5. **Return to Now** — an explicit affordance restores the currently authorized situation; reading position should survive ordinary in-surface navigation when practical without anchoring fiction to a renderer page number.
6. **Read anywhere** — mobile 320px widths, keyboard, reduced motion, and enlarged text must not clip or omit meaningful prose or choices. Accessible semantics outrank simulated book physics.
7. **Trust system status** — important system status is never disguised as a **fictional clue**. No fabricated model status, progress, fictional time, reward, or autonomous NPC choice presented as published fiction.

A generated synopsis does not replace the original published passage ([Reading a long life](return-and-journal.md#reading-a-long-life)). Scene styling does not recolor system danger or focus ([Visual hierarchy and ownership](design-system-and-expression.md#visual-hierarchy-and-ownership)).

## Non-negotiables

What the in-story experience must never compromise:

**A situation, not a simulation dashboard**

- The character may be a person, microbe, distributed mind, or something stranger. No mandatory body sheet, inventory, currency, map, or tavern.
- No chapter model or compulsory plot structure. Quiet periods are meaningful.

**Choices are intentions**

- The player chooses **intentions**, not guaranteed outcomes. The rules engine—not the UI or model prose—decides committed consequences.

**Time is accepted, not ambient**

- Fictional time advances only through **accepted commitments**, not because the browser is open or closed.
- A timed process may be interrupted; a result is not earned at its start. **Never animate false success.**

**Truthful waits and states**

- Provider spending, generation outcomes, and technical recovery need honest states and explicit consent where required.

**Honest demonstration**

- Portfolio honesty: the public demonstration must communicate the unique promise **without lying** about simulated versus durable behavior.

## Demo vs live

**Public `/demo` (authored prototype).** The route is an **authored** browser prototype that needs no sign-in or provider. Its manual time and reset behavior are recorded in [presentation runtime](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/client/presentation-runtime.md#source-grounded-baseline-inspection-2026-11-13-revalidate-before-px01). Refreshing starts over. Demo controls explore presentation; they are **not** production rules for time or absence, and **demo time is never real game time**.

**Authenticated live stories.** A live story shows truthful waits against server deadlines (including Pause/Resume when controllable). Reloading must not restart an accepted wait.

## Human validation honesty

Landed UX, PX, and PF portfolio work is **not** a claim that human UX comprehension is validated. New UI work still requires an owner-selected Change. The historical Living Book POC acceptance walkthrough is **NOT RUN**; nothing in that record counts as passed human proof.

### Illustrative positive (not demonstrated)

*Illustrative specimen only—not live acceptance or a guaranteed code path.*

A player reads a **long published passage** with **six distinct illustrative choices** visible as one coherent group. They submit one authorized intention; the client briefly loses the HTTP response. On reload, the UI **recovers the same operation identity** without a second submit, keeps the last readable passage on screen, and eventually shows a truthful received, pending, or completed state—never fabricated success.

### Negative

**Do not** clip or hide a valid choice, accept a **stale submit**, allow a **duplicate action**, show **false arrival** before publication, or present **fabricated success** when the server outcome is unknown.
