# E1 product architecture | a collection of lives, not an administrative dashboard

**Standing:** designer's proposed product direction, 2026-11-30; inspected main `a294e7d67555bc5e4796f77f3165c45e06264467`. Not ratified, production source, or construction authority. [Scope](SCOPE.md) and [horizon](HORIZON.md) remain the boundary. [Interactive specimen](specimens/surface-lab.html) compares spatial compositions using invented data, with no network or production import. It is not a new game implementation.

## 1. Product thesis and reader hierarchy

Offscreen is a personal collection of persistent fictional lives, an intimate place to inhabit one, and eventually a creative environment for shaping reusable worlds. The user should never have to think in internal entities or deployment stages to decide what to do next. Organize by **choose a life → inhabit a life → remember or shape that life**. Creation is a threshold, not a settings dashboard. Fictional expression can change within a stable, legible interaction grammar. Use precise plain language for real operation states; literary language for the fiction. No universal fantasy skin, mandatory humanoid mechanics, or permanent literal book.

The account holder, player, reader, director, explorer, creator and curator are jobs, not authorization roles. One person switches jobs in context. Their primary attention target changes accordingly. Account, usage and accessibility remain reachable without competing with reading. Staff and developer experiences are independent and are not player navigation.

| Environment | Primary job and attention | Secondary or later | Explicit anti-pattern |
| --- | --- | --- | --- |
| Collection | Recognize a life; continue or create | Drafts, pending launch, organization, discovery | Status-code table; compulsory dashboard metrics |
| Creation | Express a premise or select prepared experience; start | Optional supported customization, later fork and authoring entries | Mandatory preview/review/Start; required character or rules |
| Story | Read the present, choose, see truthful consequence preparation | Journal, contextual knowledge, direction | Always-on workspace sidebar, admin concepts, fixed-height book |
| Journal (within story) | Find and read exact past material, return to Now | Overview, search, source-linked threads, fork lineage later | Past offers actionable; fabricated chapters; current state as history |
| Creative environment (later) | Create reusable source material and experiences | Editions, rights, publishing, mounting | Raw player access to mission-private Workbench |
| Personal layer | Account and personal accessibility preferences | Consent, spend, notifications, data lifecycle later | Mixing personal access with campaign locks |

## 2. Destination and navigation candidate

Keep stable existing E1 URL entry points, not a rename campaign. The public home, demo, staff, developer and legacy draft paths retain their existing contract. Proposed new composition operates **inside** the current authorized page and hydration boundaries, not in the shared authentication layout; that layout also serves routes such as Chamber. Global private provider alone is not object authorization. No production placeholder page or dead link for a missing feature.

| Semantic destination | E1 actual route / view | Navigation rule |
| --- | --- | --- |
| Stories | `/stories` | Collection root; actual paginated stories and separate drafts. Create always reachable. |
| Create | `/stories/new` | Prompt launch; prepared section only with supplied catalogue. `/stories/launch` remains compatibility redirect. |
| Draft | `/stories/:id`, `/stories/:id/preview` | Existing saved-draft workflow and recovery, not mandatory new story path. Keep reachable from drafts. |
| Now | `/play/:id` (existing `#story-frame-now` alias) | Current committed snapshot only; explicit labelled Now and Journal navigation. |
| Journal | `/play/:id#story-journal` | Preserve existing hash route and Back/Forward semantics; history selection remains local in E1, with source identity rather than physical page. |
| Story settings | Existing disclosure in Play | Contextual out-of-fiction control, preserve supported fields; no new API. |
| Account | Existing sign-out/account affordance | No fake account destination. Personal preferences extension seam, not a promise of persistence. |
| World/You | No new route in E1 | Only existing supported facts/controls and a contextual composition slot when meaningful; fixture contrasts demonstrate later possibilities. |
| Creative Library | No new route in E1 | Independent conceptual environment; test-only representative screen; no public authoring. |

Why retain the hash in this evolution? Actual `StoryFrame` uses hash and history events to choose the Now/Journal leaf, and `StoryHistoryView` holds historical selection local to the feature. Preserving it avoids a deep-link/API redesign and retains working incoming links. A later Journal cycle can explicitly add durable historical deep links (story plus exact scene identity) without modifying current-offer authority. Do not promise shareable scene links in E1. Browser Back/Forward navigates destinations; adjacent historical reading does not have to insert a browser entry for every scene. A selected scene never changes the current story head. On story/viewer replacement, discard stale local historical selection and close old subscription; respect accepted owner lifetimes. On Now→Journal→Now, no automatic decision, paid effect or fictional time; current offers come only from the latest authorized snapshot. Do not force scroll to a new scene while the user is reading history; explicit return and restrained published-arrival notice.

## 3. Collection grammar: separate independent dimensions

An old saved life remains a life. Do not infer completion, pause, unread state, urgency, or fictional progress from last-opened or last-modified timestamps. Organizational archive is explicitly requested, not inactivity; E1 has no new archive mutation. Future grouping is orthogonal to state. Use the actual API list ordering; no claim that first means last played, most important or needs attention. When a real last-played projection exists a Continue affordance may use it; otherwise all stories are equally valid. Show a title and only authorized identifying details that exist (premise, current excerpt, storyteller label or state where meaningful). Do not fabricate metadata. Distinguish no stories from a failed read, pagination from end, and saved draft from playable story. A pending launch is neither; if it is only known to the launch recovery path, don't invent a cross-story pending listing. Expose actual recovery from that existing destination; a future operation collection requires D09 projection.

## 4. Journey contracts (selected candidate, not API schema)

| Journey | Entry and primary result | Interruption / boundary |
| --- | --- | --- |
| First return, empty account | Stories explains premise briefly and offers Create; existing demo accessible secondarily | Verified empty only; loading/denied/offline not empty |
| Return after months | Select recognizable saved life; show current authorized scene and actual choice/status | No expiration by inactivity; no forced recap or generation |
| New prompt | Create one verbatim prompt, supported optional fields, one launch, recover status then open ready story | Existing stable launch identity and form snapshot; no duplicate submit; do not imply catalogue exists |
| Prepared experience | Server-supplied experience with Play and supported customization | Current `NewStoryPage` passes `presets={[]}`. E1 conditional rendering/fixture only unless an authorized existing real catalogue is separately established. |
| Choice | Read all source paragraphs and offers, choose explicit intention, show receipt/status | Disable commandable stale/pending offers; no retry on remount; distinguish accepted from published |
| Leave while working | Back to Stories or Journal without sending another command | Existing recovery/receipt on return; no new background notification system |
| History | Open Journal, browse loaded paginated chronology, select exact original scene, return to Now | Historical reads inert; preserve existing checkpoint-gated fork affordance and refusal; no new fork-from-creation |
| Story direction | Supported settings accessible, explicit apply | Preserve actual captured impact/authority; no retroactive changes or enlarged spend |
| Missing capability | Continue actual supported use; optional contextual UI omitted | No empty navigable page merely to imply a feature exists |
| Lost connection / uncertain operation | Keep last authorized committed text readable while allowed by owner fence; offer supported recovery | Distinguish connection failure from operation failure; if owner suspended/retired, accepted E1 fence takes precedence over readability |

## 5. Storyteller as a cross-cutting interaction, not a peer page

During active reading, keep Storyteller presence quiet. During a launch or turn awaiting a result, expose a clearly located status surface adjacent to the task. Reuse existing operation/command hooks and status projection; retain current committed prose and selected intention receipt if available. A generic truthful waiting state is better than a fictional activity. No estimated completion percentage or prescribed linear steps. Future D05/D06/D09 seam: safe owner-authorized operation observation, known activity category, optional approved public description, observation identity/order and recovery; source authority is separate from events. A reconnect obtains authoritative current state. Do not show raw tool arguments, reasoning, private consultation identities, scratch, proposed spoilers or provider charges as fiction. Rich activity in the specimen is explicitly synthetic and demonstrates placement only.

## 6. Composition alternatives and provisional choice

Compare with identical fixtures and jobs, not different art or story quality. The existing [research](../../../../research/player-experience/README.md) already explored Living Codex, Responsive Stage and Field Edition; reuse their evidence and counterexamples without importing their old geometry. This new specimen compares three simpler structural alternatives:

| Candidate | Strength | Weakness / reversal condition |
| --- | --- | --- |
| Continuous editorial reader | Excellent long text, phone, quiet and nonhuman stories; stable measure | Less simultaneous context; optional details must remain discoverable |
| Adaptive stage + context rail | Rich waiting or contextual information visible on wide screens; strong orientation | Can distract from prose; must collapse without losing controls or implying persistent sidebar |
| Literal book frame | Recognizable metaphor; delightful for some reading | Fixed leaves/physical pagination impose fragile geometry; historical source not physical page; unsuitable as default |

Propose **continuous editorial stage with a conditional context region**, inline on narrow widths, no permanent sidebar or mandatory book. Render status prominently when it matters, subdued otherwise. The specimen's rail alternative is a contrast, not the selected constant layout. Book alternative is fluid framing only; does not prove pagination. The initial visual thesis is calm editorial typography, warm neutral surfaces, purposeful accent, high contrast, no mandatory art. This is a baseline to test, not the final palette or expressive-world system. Collection can be more spacious and browsable than the reader. A shared small vocabulary (navigation, typography, action, notice, surface, focus, spacing) is the glue, not uniform screen chrome.

## 7. Design-for-change tests and ownership

- 1,000 scenes: future Journal replaces its own list/index/selection model; Now and choice hooks stay unchanged, collection stays unchanged. Need explicit historical identity later; no current snapshot masquerade. The E1 fixture pages locally; it proves layout only, not server pagination or search.
- Future public activity stream: replace status projection adapter/consumer in operation presentation, not scene text or command identity. Need D05/D06/D09 safe event/recovery contracts before production exposure. Private event denied before serialization, not hidden via CSS.
- Nonhuman and no-art: story shell and reading order unchanged, contextual self/world omitted or different; no required inventory/map/avatar. Test extremely long title, paragraphs and options with narrow and enlarged reading.
- Creator and alternative continuity: independent authoring/creation features reuse shared shell vocabulary and enter through existing semantic story destination once authorized. Do not import authoring into the reader or derive fork checkpoint from URL alone.
- D07 renewed path: replace guarded feature-specific data/command bindings when shared contracts settle; presentation consumes actual approved read and callback state. No generic fake backend or broad adapter abstraction in E1. Retain existing supported path until parity and acceptance; coordinate route joins with D07/D08/D09.

**Knowledge receipt:** interface-design-craft (visual thesis, pattern choice, hierarchy, accessibility) and frontend-state-and-async (state authority, effects, cache, mutations) favor distinct environment compositions over shared dashboard, conditional stage over permanent book/rail, and existing guarded feature state over a new global store. Reverse if representative render/interaction evidence disproves hierarchy or local composition causes identity/recovery regression. Required evidence is real browser specimen + existing behavior mapping and focused affected source proof, not another design-system catalogue.
