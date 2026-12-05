# Wave VI | Independent launch prompts (prepared; not issued)

Each prompt is ready for the owner to issue to a dedicated designer. Issuing one is the launch; nothing here is launched. Every prompt shares this preamble:

> Repository `DenisSkulovic/offscreen-rpg`. Refresh actual `main`, read `AGENTS.md` and the applicable Design route (architecture laws, review policy investigation depth, design method). Read the [Wave VI README](README.md), [JOURNEY](JOURNEY.md) and [COVERAGE](COVERAGE.md); they are central proposals, not decisions. You own only your dossier; record counterpart offers with exact revisions; shared catalog and canonical edits belong to central custody. Preserve all existing product requirements and ratified Wave V decisions; do not remove, defer or narrow planned features without explicit owner approval; raise simplifications as proposals. Prefer mainstream mechanisms (Next.js App Router, React, shadcn/Base UI, Tailwind, TanStack Query when needed, NestJS, PostgreSQL/Drizzle, Temporal, AI SDK, Mastra at the pin). No production code, provider calls, Worker activation, deployment, migrations or construction dispatch. Present owner decisions with the mandatory visual briefing. Deliver an E1 candidate in your dossier and a session entry.

## FSX-D01 First Story Experience

> Design the authenticated first-story experience end to end: Home, creation (prompt, optional profile with default, optional template, up to four references, quote folded into Begin), initialization progress, ready, play (read and choose), history and recovery, as a functional development-grade UI. Produce screen states (loading, empty, error, held, failed), exact NestJS HTTP command/read contracts with status codes, replay and conflict semantics, and client/server state ownership. Reconcile D-1 (single launch vs dev hold; production must not gain a mandatory Start), D-5 (Home recency) and D-6 (profile selection) against canonical product docs, and propose the canon amendments. Answer CF-1, CF-2, CF-6 and CF-7 with CAM before WVW-04/WVW-07 dispatch. Dossier: `work/designs/open/first-story-experience/`.

## SCP-D01 Starter Content and Profiles

> Define the smallest real starter catalogue and its reproducible provisioning through existing owners (Storyteller, content-packages, `content/`, Stories provenance): built-in profiles and the default, built-in craft skills, reviewed prompt templates, and whether one prepared experience belongs in the first slice (D-7). Design the held built-in profile/skill publisher (CF-3): manifest, digest identity, operator command, idempotency, upgrade and retirement that never break captured pins. Distinguish prompt templates from prepared experiences. Record the licensing status of the existing fixture world/start. No CMS or new package. Dossier: `work/designs/open/starter-content/`.

## DUR-D01 Durable Writer and Funded Execution (reactivates `backlog/durable-agent-execution`)

> On launch, move the dossier to `open/` through the lifecycle. Design production durable execution and funded dispatch for the Story Play writer (initialization, opening, continuation): finance-first admission with quote and consent in one user action, the `initialized` checkpoint and dev hold funding (D-1, D-1b), per-step Activities on an owned queue in a generic Worker host, exact Run fencing with Usage, a production Models generation path with T1/T2 and one-use dispatch, Usage seam C and CAM-Q6, retry eligibility, held/unknown outcomes, payload custody, versioning and recovery without regeneration. Define the durable progress record with LWP (CF-4). All inherited constraints and held gates stay binding; no activation or paid call. Coordinate FND, Usage, Entitlements, CAM, LWP, DWB, DEL.

## LWP-D01 Live Writer Progress (reactivates `backlog/agent-streaming`)

> On launch, move the dossier to `open/`. Design live writer progress for two consumers: the player progress tier and the developer workbench tier. Separate committed state (GET truth, SSE hint), durable progress (persisted, replayable) and provisional previews (ephemeral, dev only, never acceptance). Compare AI SDK 7 stream parts, NestJS SSE and browser EventSource; evaluate cross-process delivery from Worker to API over existing infrastructure (PostgreSQL LISTEN/NOTIFY precedent, Redis pub/sub or bounded Streams, Temporal queries, polling) with measurements where cheap. Specify event identity, reconnect and snapshot recovery, per-tier authorization, limits and backpressure, and bounded retention. No speculative event framework. Coordinate DUR, CAM, FSX, DWB, Models (LLM-PF-H01).

## DWB-D01 Developer Story Workbench

> Design the developer story workbench: committed collection by edition, authorized references, working files, scratch, retained drafts, diffs, tool calls and results, provider reasoning summaries where supplied, explicit plans, skills, child research, execution state, token and cost, exact publication changes, with live updates. Define the separate audited dev capability with AUTHZ (D-2; not a story-owner privacy bypass), the inspection read model over existing owners and any missing records (CF-4), and dev retention versus selected working-file cleanup (CF-5, owner approval required). Never request or reconstruct hidden chain-of-thought. Dossier: `work/designs/open/story-workbench/`.

## PLIB-D01 Product Library (first-story slice)

> Use the existing prepared dossier. Prioritize reference-collection selection at creation, story archive and permitted document browsing with spoiler disclosure, and a read-only document view shared with the workbench. Preserve the broader collection-management vision without making it a prerequisite. Dossier: `work/designs/open/product-library/`.
