# FPC-D08 | Authenticated API and Web Integration

**Standing:** ARCHIVED 2026-12-02 at bounded inactive source scope; see [acceptance](ACCEPTANCE.md) and the [implementation record](implementation-record/README.md). Historical standing follows unchanged: OPEN, independently DEFENDED and owner-ratified 2026-11-30; canonical selected contracts promoted; [construction batch](../../../designs/archive/authenticated-api-web-integration/implementation-record/README.md) READY (12 Changes / 37 cards) at `a434291a1b3e6870c8a17fef4b99f43b1de0c78b` per [independent readiness pass 02](../../../designs/archive/authenticated-api-web-integration/implementation-record/readiness/pass-02.md). Not commissioned; source and native proof NOT RUN. **Owner:** repository owner; designer: owner-assigned ChatGPT session (read-only), coordinating API, web, identity and deployment owners. **Source baseline:** main [`06fa5655c05ff1639fea0c4a521226f014e451c0`](https://github.com/DenisSkulovic/offscreen-rpg/commit/06fa5655c05ff1639fea0c4a521226f014e451c0); [original launch stub](https://github.com/DenisSkulovic/offscreen-rpg/blob/06fa5655c05ff1639fea0c4a521226f014e451c0/work/designs/backlog/authenticated-api-web-integration/README.md), originating 2026-11-29. [Programme obligation](../../../undertakings/open/first-playable-campaign/UNDERTAKING.md#intermediate-evolution-obligations-the-application-edge). D08 E1 denotes the first evolution of this Design, a candidate API Foundation E2, not a replacement for accepted API E1.

The original kickoff questions and workshop sequence below are historical design context, not current construction instructions. Current authority is the ratified architecture, promoted contracts and reviewed construction batch.

## Purpose and direction

Build the trustworthy application entrance that future campaign, Library, Workbench, account and other application features can reuse. A real authenticated browser or request-bound server render must reach the renewed Nest application over an intentional supported network route; the owning application use case must receive an actual authorized actor, not a browser assertion. Session identity, resource authorization, network reachability and application effect admission are different guarantees.

**Provisional posture: evolutionary edge renewal.** Preserve proven mechanisms and accepted compatibility, but do not transplant the entire exploratory backend. Prefer one coherent long-term application edge, conventional same-origin browser access, Next.js as presentation/SSR and Nest as application transport/composition, with Better Auth as the existing session authority. The exact process, module, credential and routing realization is open. Do not infer that existing legacy Nest composition is the desired host or expose the isolated E1 operator route merely because the same workspace contains it.

```mermaid
flowchart TD
  B[Browser] --> E[Same-origin edge]
  E --> W[Next pages and SSR]
  E --> N[Renewed Nest application routes]
  W --> N
  N --> I[Existing identity authority]
  N --> U[Authorized application use cases]
  I --> P[(Session persistence)]
  U -. successor .-> D[D09 / D04 / D06 operations]
```

This is an illustrative responsibility map, not a selected deployment topology. The private E1 synthetic operator entry remains isolated and is not on this browser path.

## First evolution candidate

Prefer one small, real provider-free authenticated vertical slice, using a bounded developer playground if useful. It should exercise the renewed Nest capability through the actual supported browser and SSR paths, with a separately authorized synthetic application capability and a safe response. An ordinary player does not gain developer privilege. An owner-scoped fixture must have distinct owners and enforce actual resource access; fixture identity cannot be an allow-all substitute for native session validation. A deterministic bounded read or non-durable computation is sufficient if it distinguishes the edge guarantees; do not introduce a durable operation store, workflow engine or paid effect merely to make the specimen impressive. The playground is a proof consumer, not a permanent product commitment; combine with D09/D07 later if a smaller joint proof is justified.

| In scope (candidate) | Outside this evolution |
| --- | --- |
| Actual session/actor resolution, incarnation and stale-session handling; trusted credential forwarding; distinct player, staff, developer and service scopes | New identity provider, custom auth service, public onboarding, invitations, shared play, generalized privilege framework |
| Explicit versioned routes, browser and SSR network path, Origin/CSRF/header trust, bounded safe DTOs, dependency failure and readiness | Broad legacy API migration, new permanent backend, direct browser access to the private E1 operator API |
| Compatible local topology, service reachability, explicit opt-in/cutover and rollback boundary | Public hosting, release activation, service mesh, speculative caching or scaling machinery |
| A provider-free edge specimen and its negative proofs | Campaign truth/publication (D04), durable execution (D06), durable operation admission/delivery (D09), provider and financial authority (D03), player UI integration (D07), visual redesign (Player Experience Renewal) |

## What exists at kickoff

- [API E1 acceptance](../../archive/api-foundation/ACCEPTANCE.md): 18/18 Changes joined; bounded source accepted at `d49d87157f594c090bbe4dcb3e3e171d9f73295c`; native 0/26 NOT RUN, private operator/CLI path only. The [foundation entry](../../../../apps/api/src/foundation/main.ts) is separately compiled and has no session middleware in its accepted graph. Do not expose its journal/direct-start semantics as application admission.
- [Next E1 acceptance](../../archive/nextjs-foundation/ACCEPTANCE.md): 28/28 Changes joined; bounded source accepted at `ab4cff1c6093994d655ea2a7e82ad5fa9c7d5ad7`; latest native suite NOT PASS, C2 fresh RSC after cookie replacement incomplete. Existing guarded legacy `/api/web/v1` remains a compatibility boundary. Source acceptance is not permission to activate or qualify a native consumer.
- Initial source anchors inspected at the baseline: [authOptions/createAuth](../../../../apps/api/src/modules/auth/auth.ts) use Better Auth with PostgreSQL-backed sessions, trusted configured origin, disabled cookie cache and database rate limiting; [IdentityService](../../../../apps/api/src/modules/auth/identity.ts) resolves native player proof and guarded incarnation tags; [requireViewer](../../../../apps/web/src/server/viewer.ts) uses request-bound cookie/bootstrap and rejects tagless success, not endpoint authorization; [Next config](../../../../apps/web/next.config.ts) has segment-bounded legacy rewrites in local/dev and no release-edge external rewrites. These are source observations, not end-to-end proof.
- Canonical owners: [identity and access](../../../../docs/technical/platform/identities-and-access.md), [HTTP contracts](../../../../docs/technical/platform/http-api-and-client-contracts.md), [client architecture](../../../../docs/technical/client/architecture.md), [client state](../../../../docs/technical/client/state-and-server-boundary.md), [deployment and compatibility](../../../../docs/technical/platform/deployment-and-compatibility.md), [deferred qualification](../../../../docs/technical/platform/verification-programmes.md), [API source and driver gaps](../../../../apps/api/README.md). Preserve their guarantees; do not promote this proposal over them.

## Decisions to investigate next

| Decision | Candidate alternatives / questions |
| --- | --- |
| Host composition | Add renewed routes to an evolved common Nest host; explicitly isolate a transitional application composition; compare migration and shared identity costs. No permanent duplicate authority. Inspect real import graph, runtime dependencies and startup boundaries. |
| Session and actor contract | Reuse native Better Auth validation in the application API, or a narrowly justified delegated credential if composition requires it. Evaluate session freshness, tag semantics, revocation, actual resolved owner and staff/developer privilege. Do not equate tags with credentials. |
| Network and HTTP | Same-origin gateway routing plus SSR service calls versus narrowly justified Next mediation. Inspect dev/local/release profile, route allowlists, service/port, trust headers, Origin/CSRF, cookie scope and no-store behavior. Select only a supported topology. |
| First proof consumer | Bounded read/computation and owner fixture versus a narrowly admitted synthetic application operation. No E1 operator direct-start reuse; no duplicate D09 design. |
| Compatibility and activation | Identify exact supported legacy consumers, route ownership, disabled paths, configuration/readiness, cutover/rollback and relevant native prerequisites; distinguish isolated source proof from real adoption. |

## Cross-Design seam convergence

- D09: provisional offer is a trusted request-bound actor context plus versioned transport/error conventions. Exact identity fields, stale-session semantics and credential mode remain unsettled; D09 owns durable IDs, receipts, retry/recovery and committed progress. No operation ID is a credential. Settle indispensable shared semantics before affected freeze; independent fixture-driven construction need not wait for all D09 work.
- D04/D06: domain authority owns admission/publication and execution owns durable custody. D08 does not define or invoke arbitrary domain effects. D03 owns provider/financial authorization. No new persistence or workflow contract is offered here.
- D07 and Player Experience Renewal: consume the authenticated edge without making the playground a required player space. Preserve guarded legacy compatibility until explicitly selected cutover. Coordinate actual route and client ownership at natural checkpoints.
- API/Next/Worker/environment owners retain deferred native gates. Identify the exact prerequisites of the selected topology and specimen, not a global qualification barrier to unrelated offline source work. Use contract-faithful, explicitly test-only counterparts where sufficient; never claim fixture evidence is native adoption.

## Freeze and proof intent

Before freeze: select the bounded outcome and exact actor/session semantics, host/route/network and dependency composition, privilege checks, DTO/error/credential custody, compatibility/cutover and proof criteria; trace actual entrypoints and negative cases; compare alternatives, make a discriminating specimen and resolve affected High/Critical objections. Design for future shared access, additional clients and independently deployed application features without building them now. Architecture defense and independent review apply to the material boundary; owner ratification precedes canonical promotion and construction readiness/commission.

Target proof (not a frozen test matrix): actual supported browser and SSR requests reach renewed Nest with native session validation and a properly authorized fixture; anonymous, expired/revoked, wrong-owner, changed-session, wrong-privilege, forbidden-origin/header and wrong-route requests cannot disclose or cause unintended effect. Demonstrate backend/identity dependency loss and safe restart/unavailability, no credential/private DTO leakage, no operator-route exposure, preserved legacy behavior, and relevant native service reachability. No paid calls, deployment, runtime permission or implementation commission implied.

**Host workshop:** [HOST.md](HOST.md) records the source-grounded preferred composition direction and alternatives; deployment and identity realization remain open.

**Identity workshop:** [IDENTITY.md](IDENTITY.md) records the proposed request actor and authorization-time semantics, developer fixture boundary and dated cross-Design seam offers; physical credential realization and counterpart agreement remain open.

**Network workshop:** [NETWORK.md](NETWORK.md) refines HOST and IDENTITY: one existing physical application service with explicit renewed composition, owned dev-slot route/credential custody and candidate bounded request settlement. Exact specimen and proof remain open.

**Component workshop:** [EMBODIMENT.md](EMBODIMENT.md) selects the concrete request lane, exact fixture routes/codec, custody and proof; [design specimen](specimens/application-lane.mjs) 10/10 PASS (original model) on sandbox Node 22.16.0 (not real integration). Superseded in relevant details by author defense below.

**Author defense:** [DEFENSE.md](DEFENSE.md) records pinned upstream evidence, native expiry housekeeping, exact parser/shutdown and launch-scoped activation decisions, proof and cross-Design convergence. Original author model 12/12 PASS in sandbox (historical); real native qualification remains NOT RUN. Not an independent verdict.

**Committee pass 01:** [unchanged verdict](committee/pass-01.md), REVISE AND RE-DEFEND against `9c39ebf31043a3167b98450eedaa52c60e055c49` (0 Critical, 3 High, 5 Medium, 1 Low). [Corrective author revision](DEFENSE.md) addresses H01–H03 in owning sections; 18/18 author model PASS; see pass 02 below. Native NOT RUN.

**Committee pass 02:** [complete independent verdict](committee/pass-02.md), DEFENDED for the selected E1 at `eaa59a7a5f9b4115a1289283255fab1fb45142a5`. H01–H03 closed at architecture scope; 0 open Critical/High, 5 Medium and 1 Low deferred with original durable destinations. Independent exact model 18/18 and four additional sequence tests PASS; standalone Node HTTP contrasts PASS (sandbox Node 22.16.0). Compiled/native qualification NOT RUN. Reviewed contracts unchanged at observed main `d783826b64f707952d09e54d60813e7a1f6cda79`; owner ratification recorded below.

**Owner ratification:** [owner acceptance](OWNER-ACCEPTANCE.md), RATIFIED at `eaa59a7a5f9b4115a1289283255fab1fb45142a5` on 2026-11-30. Selected contracts promoted with this delivery; [reviewed construction batch](../../../designs/archive/authenticated-api-web-integration/implementation-record/README.md) (12 Changes / 37 task cards; independent [readiness pass 02](../../../designs/archive/authenticated-api-web-integration/implementation-record/readiness/pass-02.md) READY). Native NOT RUN, no commission.

**Next decision:** explicit owner commission of source construction within the existing dependency gates. Verify actual local worktrees and shared writers before dispatch; no native authority implied. Actual source and native execution remain NOT RUN; material contract contradictions return to planner. No additional readiness committee for unchanged scope.
