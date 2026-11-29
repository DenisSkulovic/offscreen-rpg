# Next.js Foundation | E1 exploration

**Standing:** OPEN, proposed, not defended or ratified. Owner + designer. Investigation baseline: `main@908d10d03255673bcbbf6dae6f868db8db060f10` (2026-11-29). Next review: after the bounded native runtime specimen and remaining integration-owner reconciliation; defend the E1 candidate. Metadata probe returned; see RUNTIME.md for evidence and selected candidate profiles. No implementation, live operation or spend commission.

**Posture:** clean-slate target, selective reuse, evolutionary delivery. `apps/web` is a legacy exploratory product application with some narrowly evidenced mechanisms. Neither its layout nor its maturity defines the destination. The current selected client contracts are constraints until explicitly reconciled or superseded, not blanket proof or a mandate to perpetuate POC behavior.

## Direction and selected investigation boundary

The Next application is the web presentation host, not a second application backend or game authority. It owns rendering, navigation composition, request-bound access to published API projections, the server/browser serialization boundary, web-specific recovery and configuration, a deployable runtime, and browser interaction composition. Nest and domain packages own authorization, durable commands, state, jobs and spend. Infrastructure owns ingress, workload admission, environment identity and routing. The browser is not a trusted execution authority.

E1 candidate: a coherent and independently verifiable Next runtime foundation in the existing workspace, using the native App Router and Node standalone deployment. Make server/browser imports, identity lifetimes, rendering, API reachability, configuration and health explicit. Qualify public rendering and representative private read/recovery against a controlled API fixture and existing compatible backend where authorized. Preserve legacy routes/commands as a bounded compatibility consumer until separately selected migrations; do not add fake product functionality or expose new backend capabilities. Do not commission a new workspace or duplicate production host by default. An executable specimen is isolated test evidence, not a shadow product.

Read [ARCHITECTURE](ARCHITECTURE.md) for candidate ownership and alternatives and [INVENTORY](INVENTORY.md) for initial source facts, unresolved evidence and qualification route. E1 stops when the host boundary works in the selected profiles, with negative proofs for identity/cache isolation, origin/transport configuration, imports and route exposure. A successful Next build alone is insufficient. The refined [runtime and ingress candidate](RUNTIME.md) records the release/dev split, config, health and identity decisions; [local pin and caller probe](PIN-PROBE.sh) supplied installed/source evidence; [NATIVE-PROBE.py](NATIVE-PROBE.py) is the isolated release-host specimen, not implementation or qualification.

## Parallel design constraints

- API Foundation E1 currently proposes a private operator-only synthetic mission host, with no browser or public routing. It is not a player API replacement, and no Next request may target that authority. Keep the legacy API compatibility boundary until an accepted successor has explicit browser authentication, capability checks and public schemas. Recheck the API and Worker integration SHAs before freeze and again before promotion. No direct Temporal, DB, Game Authority or Worker access from Next.
- Wiki technical refoundation may move or retire the canonical client articles. Coordinate with the E4 owner by semantic claim and current path, not by freezing a stale docs tree. Promote only the accepted Next-specific meaning; retain unaffected client requirements and historical evidence. No competing canonical architecture.
- Agent engineering harness evolves independently. Use current root instructions at every checkpoint; feed architecture-specific implementation guard needs to the harness owner, not a new permanent agent policy here.
- Platform/infra owners retain deployment bindings, slot lifecycle, ingress and observability custody. Do not rework their lifecycle, default role graph, resource budgets or image authority without a coordinated selected change. No foreign resource use or automatic activation.
- Product E3 superseded the literal-book permanence decision. E1 preserves existing safe presentation behavior as compatibility evidence, not the old art direction or page flows as future product truth.

## Subsequent candidates (not a second queue)

| Evolution | Decision territory and reactivation trigger |
| --- | --- |
| E2 Frontend application and state architecture | After E1 host contract: feature ownership, remote state and forms, query/hydration identity, command state machines, subscriptions, cancellation, errors, testability; use one meaningful vertical slice rather than migrate every feature. |
| E3 Design system and UI primitives | After shell boundaries: semantic tokens, CSS strategy, responsive layout, accessibility, headless primitives/component tooling, Storybook contracts, motion, typography and component packaging. Compare CSS Modules/Tailwind/native CSS and accessible primitive libraries against actual specimens, not fashion. |
| E4 Experience surfaces and navigation | Coordinate with product experience owner once roles and journeys are selected: public entrance, player, Storyteller Workbench/Library, staff and developer surfaces; route/URL composition, interaction, IA, visual direction and cutover of legacy surfaces. May be separate designs per role, not one monolith. |
| E5 Client operations and delivery hardening | Once meaningful surfaces exist: representative browser performance and bundle budgets, production security/privacy, resilient deployment and rollout, multi-replica behavior, telemetry, accessibility and visual regression evidence. E1 still enforces its own safety boundaries. |

E2/E3 may be independent after E1; experience design can start in parallel, but implementation uses accepted contracts. Numbering is provisional sequencing, not automatic commission or priority in `work/QUEUE.md`. Revisit order at E1 acceptance and carry relevant candidates into the current technical/code-adjacent owners. Do not create detailed packets for these future evolutions now.
