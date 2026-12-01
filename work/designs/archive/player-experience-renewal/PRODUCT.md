# E1 product architecture | playable stories, not an administrative dashboard

**Convergence checkpoint (2026-11-30):** [TARGET](TARGET.md) owns the current designer candidate for the bounded E1 journey and route/feature composition. Earlier product alternatives and unresolved labels below are historical exploration where superseded. Canonical promotion and architecture acceptance are not implied.

**Standing:** space-by-space product exploration, 2026-11-30; updated against main `089bd56b66465a35e287d88eed5c9b4e79d73c51`. Not ratified, production source, or construction authority. [Scope](SCOPE.md) and [horizon](HORIZON.md) remain the boundary. [HOME](HOME.md) is the first detailed environment candidate. The earlier [specimen](specimens/RENDER.md) is rejected as a product direction, retained only for historical evidence.

## 1. Product thesis and reader hierarchy

Offscreen is a medium for playing and collaboratively developing persistent stories. A story, not a single life or controlled character, is the enduring unit. Perspective, cast, participation, scale and narrative form can evolve within supported authority. See [playable-story vision and consultation synthesis](VISION.md). The earlier life-centric environment labels and journeys below are provisional exploration, not universal ontology or selected navigation. Reconsider them against single-actor, ensemble, colony, succession and abstract stories. Creation is an invitation to imagine, not a settings dashboard. Use precise plain language for real operation states; literary language for the fiction. No universal fantasy skin, mandatory humanoid mechanics, or permanent literal book.

The account holder, player, reader, director, explorer, creator and curator are jobs, not authorization roles. One person switches jobs in context. Their primary attention target changes accordingly. Account, usage and accessibility remain reachable without competing with reading. Staff and developer experiences are independent and are not player navigation.

| Environment | Primary job and attention | Secondary or later | Explicit anti-pattern |
| --- | --- | --- | --- |
| Arrival / Home candidate | Return to a story, or begin the first one | A truthful, quiet indication of relevant pending state | A collection grid, dashboard, permanent header |
| My Stories | Recognize and choose among stories | Drafts, pending launch, organization, discovery | Forcing collection management into simple resume; mandatory Home detour |
| Storytellers (candidate) | Discover and understand creative personalities | Profiles and supported selection; meaning/scope open | Worker console, private mission workspace |
| Creation | Express a premise or select prepared experience; start | Optional supported customization, later fork and authoring entries | Mandatory preview/review/Start; required character or rules |
| Story | Read the present, choose, see truthful consequence preparation | Journal, contextual knowledge, direction | Always-on workspace sidebar, admin concepts, fixed-height book |
| Journal (within story) | Find and read exact past material, return to Now | Overview, search, source-linked threads, fork lineage later | Past offers actionable; fabricated chapters; current state as history |
| Creative environment (later) | Create reusable source material and experiences | Editions, rights, publishing, mounting | Raw player access to mission-private Workbench |
| Personal layer | Account and personal accessibility preferences | Consent, spend, notifications, data lifecycle later | Mixing personal access with campaign locks |

## 2. Destination and navigation candidate

Returning and choosing are distinct semantic jobs; whether Home and My Stories are separate destinations remains open under the [arrival comparison](HOME.md#2-arrival-switching-and-re-entry-comparison). The authenticated landing URL and any routing change remain open; preserve existing useful entry points unless a justified compatible cutover is selected. The route table is a prior source-informed compatibility map, not a frozen navigation or shell specification. The public home, demo, staff, developer and legacy draft paths retain their existing contract. Proposed new composition operates **inside** the current authorized page and hydration boundaries, not in the shared authentication layout; that layout also serves routes such as Chamber. Global private provider alone is not object authorization. No production placeholder page or dead link for a missing feature.

| Semantic destination | E1 actual route / view | Navigation rule |
| --- | --- | --- |
| Home | Landing URL unresolved | One resume or beginning invitation; see [HOME](HOME.md). No collection grid. |
| My Stories | `/stories` (existing compatibility candidate) | Actual paginated stories and separate drafts. |
| Storytellers | No new route selected | Global concept only; no live destination unless supported; separate from current-story activity. |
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
| First return, empty account | Selected arrival offers Begin a story; collection role remains distinct | Verified empty only; loading/denied/offline not empty |
| Return to latest played story | Selected arrival opens authorized current story, not a new generation | Last played distinct from modified; if unsupported use honest fallback per [HOME](HOME.md) |
| Return after months | Select recognizable saved life; show current authorized scene and actual choice/status | No expiration by inactivity; no forced recap or generation |
| New prompt | Create one verbatim prompt, supported optional fields, one launch, recover status then open ready story | Existing stable launch identity and form snapshot; no duplicate submit; do not imply catalogue exists |
| Prepared experience | Server-supplied experience with Play and supported customization | Current `NewStoryPage` passes `presets={[]}`. E1 conditional rendering/fixture only unless an authorized existing real catalogue is separately established. |
| Choice | Read all source paragraphs and offers, choose explicit intention, show receipt/status | Disable commandable stale/pending offers; no retry on remount; distinguish accepted from published |
| Leave while working | Back to Stories or Journal without sending another command | Existing recovery/receipt on return; no new background notification system |
| History | Open Journal, browse loaded paginated chronology, select exact original scene, return to Now | Historical reads inert; preserve existing checkpoint-gated fork affordance and refusal; no new fork-from-creation |
| Story direction | Supported settings accessible, explicit apply | Preserve actual captured impact/authority; no retroactive changes or enlarged spend |
| Missing capability | Continue actual supported use; optional contextual UI omitted | No empty navigable page merely to imply a feature exists |
| Lost connection / uncertain operation | Keep last authorized committed text readable while allowed by owner fence; offer supported recovery | Distinguish connection failure from operation failure; if owner suspended/retired, accepted E1 fence takes precedence over readability |

## 5. Distinguish Storytellers from in-story activity

The proposed global Storytellers environment is for creative personalities, not a live mission console or raw Library browser. Its audience, contents and E1 realization remain open. Within a story, activity is contextual and distinct from that destination. During active reading, keep Storyteller presence quiet. During a launch or turn awaiting a result, expose a clearly located status surface adjacent to the task. Reuse existing operation/command hooks and status projection; retain current committed prose and selected intention receipt if available. A generic truthful waiting state is better than a fictional activity. No estimated completion percentage or prescribed linear steps. Future D05/D06/D09 seam: safe owner-authorized operation observation, known activity category, optional approved public description, observation identity/order and recovery; source authority is separate from events. A reconnect obtains authoritative current state. Do not show raw tool arguments, reasoning, private consultation identities, scratch, proposed spoilers or provider charges as fiction. Rich activity in the specimen is explicitly synthetic and demonstrates placement only.

## 6. Composition deliberately reopened

The owner rejected the earlier lab's conventional top navigation and POC-like arrangement. Do not select editorial, rail or book compositions as the reader baseline. Each environment deserves a composition based on its job; the same navigation vocabulary need not imply identical permanent chrome. Think in layers: atmosphere, active environment, navigation, focused interaction. Home has a concrete threshold candidate and two arrival challengers in [HOME](HOME.md); no mandatory landing or global furniture selected. Later spaces remain open, including where and how to summon history while reading. No mandatory right-hand scene list or permanent book; do not make those exclusions foreclose a useful contextual history affordance. No final palette, typography, art or animation selected.

## 7. Design-for-change tests and ownership

- 1,000 scenes: future Journal replaces its own list/index/selection model; Now and choice hooks stay unchanged, collection stays unchanged. Need explicit historical identity later; no current snapshot masquerade. The E1 fixture pages locally; it proves layout only, not server pagination or search.
- Future public activity stream: replace status projection adapter/consumer in operation presentation, not scene text or command identity. Need D05/D06/D09 safe event/recovery contracts before production exposure. Private event denied before serialization, not hidden via CSS.
- Nonhuman and no-art: story shell and reading order unchanged, contextual self/world omitted or different; no required inventory/map/avatar. Test extremely long title, paragraphs and options with narrow and enlarged reading.
- Creator and alternative continuity: independent authoring/creation features reuse shared shell vocabulary and enter through existing semantic story destination once authorized. Do not import authoring into the reader or derive fork checkpoint from URL alone.
- D07 renewed path: replace guarded feature-specific data/command bindings when shared contracts settle; presentation consumes actual approved read and callback state. No generic fake backend or broad adapter abstraction in E1. Retain existing supported path until parity and acceptance; coordinate route joins with D07/D08/D09.

**Knowledge receipt:** interface-design-craft (visual thesis, pattern choice, hierarchy, accessibility) and frontend-state-and-async (state authority, effects, cache, mutations) favor distinct environment compositions over shared dashboard, distinct spaces and context-dependent composition; the former visual preference is superseded, and existing guarded feature state over a new global store. Reverse if representative render/interaction evidence disproves hierarchy or local composition causes identity/recovery regression. Required evidence is real browser specimen + existing behavior mapping and focused affected source proof, not another design-system catalogue.
