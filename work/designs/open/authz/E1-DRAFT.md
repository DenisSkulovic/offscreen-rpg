# AUTHZ-D01 | E1 working design: explicit resource authority

**Standing:** author proposal for coordinated AUTHZ-D01 / ENT-D01 investigation, 2026-12-04; not frozen, independently defended, ratified, Ready or commissioned. Repository `DenisSkulovic/offscreen-rpg`, `main`, observed source `ce7650b27cbaaa959678e13d92ee92c36936f716`, selection `fc0786b159b7e45f8b3ebc26267586e34cfd2a6a`. Local dirty paths unobserved. No source, schema, grant, deployment or provider operations. Companion: [Entitlements E1](../entitlements/E1-DRAFT.md); [counterpart offers](COUNTERPART-SEAMS.md).

## 1. Selected scope and useful milestone

Design the least mechanism needed for the first narrative-only solo experience and an explicitly admitted paid capability, while preserving privacy, independent reference-library authority, domain admission, and historical money obligations. Do not select shared-play or staff product policy. E1 selects enforcement placement and ownership, not new domain tables, tiers, staff roles or a new general permission engine. The first milestone is a defended permission contract usable by CAM/LIB/STO and a coordinated eligibility seam for USG/LLM. A source-free AUTHZ design is a valid result if no independently useful runtime mechanism is necessary.

## 2. Source reality and evidence

All paths below refer to the observed SHA unless noted; distinguish retained contract intent from active realization.

| Evidence | Observation / consequence |
| --- | --- |
| `packages/platform/authn/src/session.ts` `resolveSession`, `AuthenticatedUser` | Fresh DB-backed session lookup with `disableCookieCache` and `disableRefresh`; returns verified local `userId`, not a tenant, role, grant or payer. Reuse it. |
| `apps/api/src/modules/auth/auth.guard.ts` `AuthGuard.canActivate` | Only cookie forwarded to SDK, unavailable -> 503, unauthenticated -> 401; `request.user` receives `CurrentUser`. Actor projection for feature requests is a future thin transport adaptation, not permission implementation. |
| `apps/api/src/modules/auth/identity.controller.ts`, `auth.module.ts`, `app.module.ts` | `/me` explicitly guarded; auth and health composition only. No global future protected-route proof, Campaign/Library controllers or staff plane. |
| `packages/platform/authn/src/auth.ts`, `src/db/tables.ts`, `packages/foundation/db/migrations/0000_initial.sql` | AuthN uses Better Auth GitHub, no role plugin; OAuth `account` row is provider identity, NOT a commerce account. Initial migration has user/session/account/verification/rate_limit only. No permission/grant or commercial account tables in active registry. Do not infer absence of historical live rows. |
| `work/designs/archive/authn/README.md` terminal disposition | Adapter `transaction:true` missing, selected 1.7.29 upgrade, provider deadline and `onAPIError.throw` outstanding; native revocation/transaction/provider/OAuth proof not run. AuthN owns closure; AUTHZ cannot certify it. |
| `packages/foundation/db/src/database.ts` | Native Drizzle over one pg Pool; caller-owned `db.transaction`. No generic UoW. |
| Tracked tree at observed SHA | No AuthZ or Usage workspace manifest; no Campaign, Library, Storyteller runtime. Content-packages is an active importer/validator, not a permission provider. Worker manifest has config dev dependency only. Entitlements exists; see companion. |
| `work/designs/open/authz/FROM-API-D01-CHATGPT.md`, `FROM-AUTHN-D01-CHATGPT.md`, both GUIDANCE files | Accept coarse guard, feature-owned default deny, current actor, non-HTTP parity, safe outcomes; modify the suggested generic AuthZ package assumption (no current shared code). Accept no worker OAuth/session secrets. |
| `docs/technical/platform/identities-and-access.md`, `security-and-trust-boundaries.md` | Historical descriptions of removed IdentityService/staff/story handlers are not source truth. Preserve owner-scoped concealment, no hash authority, request-bound session semantics and the selected browser incarnation fence where applicable. |
| `docs/product/storyteller/library-and-workbench.md` | Selected one Story Library plus up to four directly mounted independently governed reference Libraries, exact editions, no automatic upgrade; mount not a grant. Mission-private staging; D04 alone publishes coherent scene and root. |
| `docs/product/admin/authority-and-governance.md` | Proposed staff catalog, not production grants. Coherent scoped grant, separate request/approval/execution, explicit attributed delegation; no cross-product of action/scope, no blanket staff bypass. |
| `work/designs/open/{campaign,library-and-workbench,storyteller}/README.md` | Domain owners are future designs. Campaign first narrative-only solo; Library independent of AI; Storyteller proposes, Campaign decides. |
| `work/designs/committee/foundation-wave-ii/portfolio-review-01.md` | §10 identifies minimal AUTHZ before playable; no permission implied by foundation joins; PR-03/05/07/12 inform counterpart offers. |

Read repository entry instructions and relevant architecture, review, design, data, server, domain, security, authority and spending guidance. Core rules: application packages enforce business authorization; SQL scope in predicate; app composition only; no speculative scaffolding; no network under transaction. Existing evidence/receipts are not rerun tests. Some long standards and historical documents were inspected in relevant excerpts, not a full historical corpus audit. Full source-reference census for Entitlements is pending (companion). Source-bound native proof NOT RUN.

## 3. Conventional alternative and design defense

| Alternative | Decision and reason |
| --- | --- |
| Explicit owner predicates + operation-local checks | Select. Native Drizzle/Postgres, authoritative state at the write/read, understandable code, no additional dependency or service. |
| Native Nest guards and explicit public route admission | Retain transport. Enforce authenticated default for feature routes, not domain policy in controllers; API/worker/CLI converge on owner operation. |
| CASL (conditional abilities) | Defer until actual repeated rules justify extraction; rules-to-SQL translation and relational conditions need parity. In-memory `can` cannot itself serialize DB authority. |
| Better Auth organization/admin plugins | Defer until approved organization or staff product semantics exist; plugins cannot decide current campaign, independent reference, or mission visibility. No new admin routes or default role. |
| PostgreSQL RLS | Viable future defense-in-depth; requires explicit role/principal lifecycle on pooled connections, policy correctness for all queries, and proof against owner/BYPASSRLS and related-row races. Does not replace domain transitions. No RLS migration now. |
| OpenFGA/Zanzibar-style relationship engine | Defer: no actual multi-hop sharing graph or independent authorization service. Separate policy storage introduces cross-store consistency/availability requirements. |

Professional sources (consulted 2026-12-04; not claims of installed dependencies): [OWASP Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [Nest guards](https://docs.nestjs.com/guards), [Nest v11 authorization/CASL examples](https://docs.nestjs.com/v11/security/authorization), [CASL SQL query translation](https://casl.js.org/v7/en/advanced/ability-to-database-query/), [Better Auth organization](https://better-auth.com/docs/plugins/organization) and [admin](https://better-auth.com/docs/plugins/admin), [Postgres 18 RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html), [transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html), [OpenFGA consistency](https://openfga.dev/blog/query-consistency-options-announcement). Native application patterns do not rely on installing a newer framework plugin. No version-specific new dependency selected; any later library adoption requires exact version/consumer proof.

Self-defense: the proposal deliberately has no generic `authorize(action, resource)` registry or universal ACL table. Native ownership scope plus small named functions has the same required effect and avoids central knowledge of resource schemas. Its main risk is omitted checks at a newly introduced entrypoint: mitigate through narrow public owner operations, no raw/unscoped export or direct storage route, route census, adversarial same-operation direct-call tests and scoped-query SQL proof. Reconsider package extraction only for real repeated security rules or a distinct trust boundary; not because the dossier exists.

## 4. Responsibility and dependency map (arrows are calls/dependencies, not authority grants)

```text
Browser (untrusted inputs / projection only)
  -> API native guard -> AuthN (verified userId, request-bound)
  -> Campaign/Library/Storyteller operation (object + action + state)
Worker/CLI trusted composition
  -> owning operation (load durable admission/actor from SQL)
Campaign -> Library (owned operations, explicit tx executor)
Storyteller -> Campaign admission / Library context / Entitlements / Usage / Models
Campaign and Library -> DB; Library -> document-versioning -> object storage
Usage -> Entitlements (current eligibility) + DB; never Campaign/Storyteller
Models -> native SDK; trusted Usage permit at final physical boundary via composition
Entitlements -> DB only if actual grant persistence selected; pure core has no DB dependency
AuthN -> DB adapter; no domain/commerce dependencies
```

No dependency from Entitlements to Usage, AI, domain or app. No dependency from AuthN to permission packages. No domain dependency on a transport guard or app. Campaign and Storyteller stub READMEs currently describe each other as dependencies: do not realize a cycle. Direction proposed is Storyteller invokes Campaign's admission/transition interface; Campaign owns admission/result contract and never imports Storyteller execution. Compose launch at real domain design; no new event bus. Domain/Usage shared transaction helpers accept native executor; package dependency graph remains acyclic. Use `AuthenticatedUser` as the existing structural actor type at the trusted seam; type import only, no runtime dependency on OAuth for domain logic. Exact future allowed manifest edges/public exports must be reviewed against module-graph rules and native cold builds. No `@offscreen/authz` manifest in E1.

## 5. Authority state and representative policy

| Authority | Owner / source | Explicit refusal |
| --- | --- | --- |
| Actor | AuthN stable local user ID; session credential resolved server-side | Missing session, unavailable identity, client-supplied user/account/role. Email/provider handle not owner key. |
| Campaign/story | Campaign SQL owner relationship, parent-child identifiers, current state | Foreign or missing ID indistinguishable; a shared parent/fork does not imply sibling access. |
| Library/doc/edition | Library SQL resource authority, exact binding/membership, visibility and revision references | Raw hash, document ID, mount or campaign ownership alone does not grant an independently governed source. |
| Workbench | Library mission/operation association and permitted writer purpose; Campaign publication admission | Player ownership of story is not private Workbench browse or publication authority. |
| Eligibility | Entitlements trusted current platform and account/subject grants/restrictions | Missing, disabled, revoked, expired, unknown capability or mismatched scope. |
| Financial | Usage verified payer, financial policy, reserved/settled facts, attempt permit | No balance-as-eligibility; no grant-as-spend; no missing scope default. |
| Staff | Future staff control-plane owner | No current production staff authority or invented superuser; explicit scoped grant and approval required when implemented. |
| Service execution | Host workload credentials plus owning durable operation authority | Environment role name, queue message, model call, service credential or workflow ID alone is not player authority. |

All relevant checks are conjunctive; domain invariants independent from permission. A user can own a scene but cannot republish a stale or invalid proposal. E1 does not define invitations, owner transfer, public Library sharing, account delegation, membership roles, retention/erasure or approval catalog. Existing authored public demo remains a separate explicit public projection; not a public flag bypass on private stories.

Proposed resource shapes for domain design, not DDL: `campaign(id, owner_user_id, state/version, ...)`, with stable AuthN user ID and owner-scoped indexes; Campaign owns exact child/scene linkage. `library(id, owner/access relation, purpose, ...)`, document membership and revision binding owned by Library; exact campaign/Story Library association is created atomically with authorized creation. A story-library-only read must validate the user, campaign binding, document visibility and Library's resource authority. A candidate for first private solo creation is a separate Library owner relation assigned from the same verified creator, with immutable binding and no transfer path; two distinct resources each have their own authority, not a mirrored campaign permission snapshot. If CAM/LIB choose a single shared relation instead, use a documented owning query or read-only join with acyclic dependency, not duplicated mutable authority. Exact schema and deletion FK behavior remain theirs (avoid default cascade deleting protected history). References have their own authority irrespective of campaign owner. Do not implement mount revocation by deleting immutable pinned evidence. Newly requested reference bytes, context inclusion, and fresh tool actions need current independent authorization; what historical derived content can be shown after revocation is a real product/retention decision. Until selected, deny newly unauthorized retrieval/exposure; preserve history without widening disclosure. Library mount is not permission, and prior lawful disclosure cannot be recalled.

## 6. Interface sketches and enforcement

Use named owner operations, not a generic policy interpreter. The examples describe contracts rather than imports that already exist:

```ts
// Campaign owner operation; scope in SQL, not post-filter.
getStory(db, actor: AuthenticatedUser, storyId): Promise<StoryViewResult>
submitDecision(db, actor: AuthenticatedUser, input): Promise<DecisionResult>
// Library owner operations use exact view and document binding.
readStoryDocument(db, actor: AuthenticatedUser, scope, documentId): Promise<DocumentResult>
// Durable activity loads operation by ID and verifies it, never trusts queue actor assertions.
executeMissionStep(db, operationId, executionIdentity): Promise<StepResult>
```

Transport-independent results: success with deliberately projected data; `not_found` for nonexistent/unowned/concealed resource; `forbidden` for known non-private action/capability denial; `unavailable` for known dependency failure; validation/state conflict as distinct domain outcomes. Unexpected bugs propagate to sanitized 500, never success or fallback. API maps missing session -> 401, private denial and absent -> same 404 shape (including nested children), known permitted-to-know denial -> 403, dependency unavailable -> 503. Do not expose protected row existence through counts, audit details, errors, search/autocomplete or timing-sensitive auxiliary paths. Do not blanket-convert SQL faults to 404. UI may display advisory eligibility, not permission. Session/owner incarnation fencing for guarded browser effects remains the existing selected contract; current actor alone does not prove that stale browser admission requirement. No client-supplied principal in body, URL, headers or query.

Native Drizzle pattern (illustrative, not code edit):

```ts
const [row] = await db.select({ id: story.id, title: story.title })
  .from(story)
  .where(and(eq(story.id, storyId), eq(story.ownerId, actor.userId)));
// Missing and foreign both absent. Select authorized projection, not full row.
```

For list, aggregate, join, update and delete scope every resource by actual relation, including child/parent and branch. Use owner-derived storage key after scoped metadata read. Never use raw object hash, storage ref or presigned URL supplied by client as permission. Authorization before cache lookup, private cache keys partition by subject, cached allow not authority. No public/user-shared caches for private data. Exact immutable bytes may be fetched outside SQL transaction following authorized snapshot; recheck current authority before a delayed response/external disclosure if needed, and do not claim recall of already returned bytes. Long-lived URLs/subscriptions require explicitly selected expiry/recheck semantics; no direct signed private URL or SSE activation in E1.

### Transactions and revocation

1. Simple owner-only write: use one scoped conditional UPDATE/DELETE with expected state/version and RETURNING; zero affected rows never success. If diagnosis required, use separately scoped read, never unscoped existence reveal. Atomic resource creation binds owner from actor, never body.
2. Multi-row write: caller owning business transition opens native `db.transaction`, locks authoritative parent/current policy and resource rows as required, checks actual current grant/binding/state, performs dependent SQL effects using same executor, then commits. No network under SQL lock. For `READ COMMITTED`, a prior SELECT alone is not a revocation fence; lock rows in deterministic order and re-read after lock. When missing grant or mutable predicate can change, serialize insertion/revocation on stable parent or use proven serializable transactions for DB-only work; locking a nonexistent row is not a lock. All authority writers use same serialization, no side door. Record concrete lock order and deadlock/retry/unknown commit proof in affected domain/USG packet. Simple row owner immutable in E1 avoids transfer races, not permission removal races.
3. Read: use one scoped projection or coherent snapshot where multiple relations must agree. Distinguish current authorization at admission from perpetual validity. On access loss before a new protected read, refuse; revocation cannot recall already exposed content. For stream/long async operation recheck each protected effect and before disclosure; exact polling/lease SLA is a later consumer decision.
4. Durable job: record subject, resource binding, intent/operation ID, purpose, relevant authority versions, native execution identity/fence, deadlines in owning SQL admission. Queue payload carries IDs, not user tokens or reusable authority. Worker loads record and verifies trusted execution binding and current authorization before each new protected action; no impersonation with service credential. Logout after actual admission does not cancel durable work automatically; resource/capability revocation stops subsequent effect admission. Operator delegation, if later built, also rechecks actual operator/grant and never silently becomes user. Exact worker/service identities and fences selected with first real consumer; no invented service account system now.
5. Paid attempt: recheck current resource authority, eligibility/restrictions and Usage authority at dispatch admission using one caller-owned transaction / native executor, with common locks covering all relevant rows or revisions. Capture intent and exact route/wire digest; Usage alone commits attempt and issues one-use physical-send authority after confirmed commit. Provider call outside SQL. A concurrent revocation before dispatch linearizes must refuse; committed dispatch authorization preceding revocation has an explicitly bounded one-send race window (expiry, no replay, final C01 check); never claim database commit and external HTTP are atomic. Exact cutoff and permit crash/unknown semantics require USG/LLM agreement. If current constraints require a stricter external cutoff, hold paid activation until a viable protocol is ratified. Known/unknown liability settles after revocation against original attempt; no new use, publication or private read granted by settlement. No automatic new send on unknown commit/outcome. Before final Campaign publication, recheck current effect authority and domain version inside publication transaction; previously paid valid model output is not publication authority.

### Audit and staff

Use existing structured logging for safe refusal/diagnostics (actor/operation identifiers subject to privacy, coarse reason, correlation, no body/credentials/prompt/grant details in user response). For sensitive grant/admin/effect mutations, the owning durable transaction records attributed actor, delegated subject if any, exact action/target, decision/approval reference, time, policy version and outcome; record successful audit only on confirmed commit, reconcile unknown. No universal audit ledger or raw prompt logging. Preserve existing proposed staff constraints without activating any staff role: intact grant tuple; distinct request, approve, execute; scoped case/purpose/environment/expiry; no role-combination escalation, no self-approval, no live authority from sandbox, no generic read implies export. Staff product/catalog and actual audit schema held for staff design.

## 7. Discriminating proof plan (future consumer, no tests executed)

| Case | Expected proof |
| --- | --- |
| Owner vs foreign/missing, list/count/search, nested child from another campaign, sibling fork | Same concealed refusal for foreign/missing; no rows/content/metadata leak. Owner positive proves test can distinguish. |
| Authenticated cookie plus forged userId, payer, staff header | Actual AuthN actor reused; forged fields rejected/ignored without effect. Missing/unavailable session never invokes domain; browser-incarnation mismatch refuses guarded effect. |
| Direct CLI or worker invocation bypasses HTTP guard | Same owning operation refuses foreign object; no raw table/storage method available as feature API. |
| Story owner mounts independently private reference without grant; authorized exact pin vs later edition | Refuse mount/read without source authority; selected edition immutable; grant does not confer source mutation; later edition not implicitly read. |
| Player requests Workbench draft, raw object key, cross-mission document, stale fork handle | Refuse even if story owner; no raw bytes/LLM context/private projection. |
| Concurrent revocation vs write | Two owned DB connections; barrier with revoke first -> write refuses; admitted write first -> committed outcome then revoke denies next. Test rollback and absent-grant concurrent insertion; no effect on failed/ambiguous commit. |
| Valid actor but stale version/invalid transition/invalid model proposal | No publish; permission not a replacement for domain invariant. |
| Worker replay, changed binding or resource revocation after enqueue | No new effect/dispatch; idempotency by owning operation; historical recovery remains possible through separate authority. |
| Staff role cross-product, self-approval, target changed, sandbox to live | Refuse; no staff implementation or production grant currently. Future staff owner proves with actual selected scope. |
| Entitlement valid but Usage denies; financial balance with no entitlement; stale grant | No provider call; original spent/unknown exposure preserved. See companion and C01. |

Tests at actual owner packages: small pure decision tests only where logic exists; real PostgreSQL integration for scoped queries, constraints and concurrency; HTTP integration proves mapping and no guard bypass; domain direct tests; offline provider transport sentinel proves zero physical sends on any denial. Fixtures use two distinct verified subjects and real bindings, no fallback permissive actor. Separate native qualification, no live/paid calls or schema edits now.

## 8. Evolution and construction boundary

| Horizon | Change pressure and smallest action |
| --- | --- |
| First solo Campaign/Library | Implement scoped owner operations in actual domain package and native guards in thin API composition. No AUTHZ package required. |
| First paid consumer | ENT pure restriction/eligibility renewal and actual current-grant lookup only if real requirement; Usage atomic recheck and C01, domain admission, no finance in AuthZ. |
| Shared play, reference sharing | Add domain-owned explicit membership/grants when product selects access semantics. Retain intact scoped grant, deny by default, current authority and revocation. No ACL graph today. |
| Staff support/admin | Separate selected staff authority, approval and audit; may justify dedicated package/library. No broad `admin` bypass. |
| Many interdependent resource types / query paths | Reassess CASL/RLS or relationship authorization against measured complexity, drift and consistency. No blanket future rewrite promised. |

Independent design work now: actor seam, enforcement principles, proof obligations, eligibility responsibility and counterpart offers. Domain-dependent: actual owner/mount/doc and mission schema, route contracts, role catalog, retention/transfer, worker execution identity. No empty source files. Construction candidates (not packets): (A) no independent AUTHZ source change; canonical promotion after review/ratification, followed by domain-owned protected operations; (B) ENT pure renewal with source census/historical compatibility and agreed USG seam; (C) ENT durable grant persistence only if selected real consumer and identity require it, with SQL qualification and no live grant. Scope B/C may be combined if consumer needs atomic persistence. No authorization framework or new package dependency selected merely to use an existing dossier. All AuthN native, browser-incarnation, C01/H01/H02, financial recovery, domain qualification and external activation gates retained.

**Before freeze:** reconcile [counterpart offers](COUNTERPART-SEAMS.md) with USG/LLM, resolve indispensable account/eligibility and transaction cutoffs, read complete remaining applicable standards and refresh actual source/reference census. Then one independent coordinated review with separate AUTHZ and ENT dispositions, owner ratification, canonical promotion and bounded implementation planning only for selected source scopes. Current state: author draft, coordination pending; no claim of independent defense or readiness.
