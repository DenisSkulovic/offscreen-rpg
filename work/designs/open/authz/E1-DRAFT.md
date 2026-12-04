# AUTHZ-D01 | E1 working design: explicit resource authority

**Standing:** coordinator-converged E1 author candidate, submitted for independent review, 2026-12-04; not independently defended, owner-ratified, Ready or commissioned. Repository `DenisSkulovic/offscreen-rpg`, `main`, observed source `ce7650b27cbaaa959678e13d92ee92c36936f716`, selection `fc0786b159b7e45f8b3ebc26267586e34cfd2a6a`. Local dirty paths unobserved. No source, schema, grant, deployment or provider operations. Companion: [Entitlements E1](../entitlements/E1-DRAFT.md); [converged counterpart contract](COUNTERPART-SEAMS.md).



**Publication impact refresh:** main `299c5d8e4a9f07a8b16514b6153794a524f3494f`; original working drafts are now published, and their exact blobs match the first handoff. Reviewed the newer Usage E1 and newly published LLM E1 at `52aed2da2b6edd2dd4eb9e4de72838a23bb12fde` (blobs `6e93688fc1b9f9f190dfa1b9165f5543fba33842` and `904b4a5623e39074f497b800401cacc264858d1e` respectively), unchanged at the refreshed head. Relevant AuthN, ENT and DB code and the catalog-adjusted ENT manifest are unchanged from the prior inspected baseline. Usage §3/§6 now explicitly specifies owner-root serialization, logical/physical identity separation and ENT nonmoney projections; LLM E1 direct execution and expense sections preserve the same boundaries. The selected order below follows Usage §6, superseding the unpublished ENT-first ordering. Earlier source evidence remains bound to its original revision; no native or behavioral proof.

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
Usage -> DB/Drizzle and validation; trusted composition binds SQL-only domain/ENT checks on its tx; no dependency on Campaign/Storyteller or AI
Models -> native SDK; trusted Usage permit at final physical boundary via composition
Entitlements -> DB only if actual grant persistence selected; pure core has no DB dependency; no Usage import
AuthN -> DB adapter; no domain/commerce dependencies
```

No dependency from Entitlements to Usage, AI, domain or app. No dependency from AuthN to permission packages. No domain dependency on a transport guard or app. Campaign and Storyteller stub READMEs currently describe each other as dependencies: do not realize a cycle. Direction proposed is Storyteller invokes Campaign's admission/transition interface; Campaign owns admission/result contract and never imports Storyteller execution. Compose launch at real domain design; no new event bus. Usage owns T0/T1/T2 transactions; a trusted paid-consumer composition binds named domain and ENT functions over their same native executor. There is no request-supplied callback or precomputed allow boolean, no nested transaction and no reverse package dependency. Domain-only transactions are owned by their domain. Package dependency graph remains acyclic. Use `AuthenticatedUser` as the existing structural actor type at the trusted seam; type import only, no runtime dependency on OAuth for domain logic. Exact future allowed manifest edges/public exports must be reviewed against module-graph rules and native cold builds. No `@offscreen/authz` manifest in E1.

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

### Trusted admission and execution input

The first supported subject model is private solo use. AuthN's local `userId` is the player principal and beneficiary identity; not email, GitHub ID or OAuth `account.id`. The real financial account is an independently provisioned `usage_account` in the USG candidate (stable authorized account key, immutable owner attribution, account UUID, revision, enabled state). In initial paid solo composition resolve exactly one actual approved account association for that beneficiary using the authoritative Usage lookup; the account must be owned/authorized for this beneficiary and purpose. No self-service funding creation, third-party payer, ambiguous association, fake account, fixture grant or automatic grant from login. The account ID is the ENT account eligibility subject, paired with the verified beneficiary; it does not replace the identity. No commercial account table is required simply to manufacture a subject. If the real mapping has not been provisioned and proven, deny. Future multi-user commercial accounts and sponsorship may separate beneficiary account and actual payer, requiring an explicit approved association model; not silently enabled in E1.

Concrete trusted values carried in a domain-owned durable admitted task and checked by the paid composition (conceptual contract; not new exported framework):

```ts
// Built by owner operations, never deserialized as authority from request/workflow.
type AdmittedTaskBinding = Readonly<{
  taskId: string;                  // actual stable domain task / admission ID
  principalUserId: string;         // AuthN verified at initial admission
  beneficiaryUserId: string;       // same user for initial solo scope
  payerAccountId: string;          // real Usage account, verified association
  action: string;                  // owner-defined closed action, not arbitrary policy name
  purpose: string;                 // exact admitted recipe/purpose
  resource: { kind: 'story'; storyId: string } | { kind: 'non-story' };
  capability: 'text.generate';      // E1 example; no media enabled
  route: { id: string; version: string }; // trusted catalog selection
  admissionRevision: string;       // owning domain version/fence
  authorityRevisions: readonly { scope: string; key: string; revision: string }[];
  executionBinding: string;         // exact trusted invocation identity (native H02 later)
  expiresAt: string;                // authoritative task deadline
}>;
```

The owner operation derives action/purpose, story identity and required independent scopes; `non-story` is selected by an actual non-story consumer, never a way to omit story scope. For story context, owner resolves exact campaign, Story Library, each independently governed reference mount and relevant visibility/mission permissions. Store exact bound resource IDs/versions and relevant revisions in the owner admission record; bind a canonical admission digest to the Usage operation. The snippet is an illustrative projection, not a proposed generic `authz` DTO shared by every domain. A worker transports only stable task/operation IDs and native execution correlation; load and compare the durable binding, never infer authority from workflow input. AI adds exact physical-dispatch identity, immutable parent logical-attempt ID, route/provider/model/price version and final serialized wire/quote digest. One stable application task maps to one Usage operation; a logical attempt may correlate to multiple separately admitted physical sends. Count logical rounds by distinct logical IDs, never equate them to physical requests; no retry or replacement run resets either bound. LLM gets the bounded execution contract plus eligibility/restriction provenance, not a payer-selection API or physical permit. USG checks real payer/account association, identity and immutable operation binding at T0/T1/T2. It records authority revisions, not session credentials or private content.

### Transactions and revocation

1. Simple private read: scoped SQL projection; missing and foreign indistinguishable. For protected lists, child IDs and aggregates scope all relations. For multi-relation decisions use a coherent query/locked snapshot where required; access to private bytes follows the authorized exact version and must be rechecked before a later protected disclosure. No cache authority. Access loss before a new protected read refuses; already disclosed content cannot be recalled.
2. Simple owner-only write: scoped conditional UPDATE/DELETE with expected owner/state/version and RETURNING; zero rows never success. Multi-row protected mutation: owning domain opens native `db.transaction`, locks current authority and mutable resource/state, reads after lock, writes using `tx`, commits. Locking a nonexistent row does not serialize insertion. Use actual stable parent/authority-scope row; missing required anchor denies; insert/change/delete of its grants locks that same anchor. No network or provider HTTP inside SQL transactions.
3. Domain admission and publication: durable record binds actor, account association if paid, action/purpose, resource and authorized exact view, task/execution identity, deadline and revisions. Each later sensitive tool effect and final publication revalidates current authorization and legal state under its own domain transaction, using the same scope-lock order. An LLM result never grants effect access. Logout after actual admission does not automatically cancel admitted durable work; resource/account/capability revocation fences later effects. Separate service execution credentials from user identity; no user cookie/token or unrestricted impersonation in workflow history. Role name or workflow ID alone grants nothing. Current session validity at initial HTTP admission remains AuthN's boundary, not serialized session-revocation-at-publication.
4. **Paid dispatch T2:** Usage opens one native `database.db.transaction` at Read Committed and acquires its existing finance advisory transaction lock `714092631` before mutable finance or authority locks. Its trusted paid-composition function is bound at construction (not caller-supplied) and runs on the exact native `tx`. It resolves actual current account association, obtains and locks authority anchors for every relevant scope, checks owner/purpose/action and exact mount/visibility/task bindings, evaluates current ENT grants and all inherited restrictions, checks applicable durable nonmoney limits, and returns exact current evidence/revisions or refusal. Compare the complete captured vector and immutable binding; stale or missing/unknown/unsupported denies. Usage alone validates financial caps/quote/attempt and conditionally transitions reserved -> dispatch_committed. No `allowed: true` from a preflight, no cache, second pool, nested tx or external I/O. T0/T1 similarly use fresh checks as USG specifies; they cannot authorize a future send.
5. **Lock order for real composed paths:** finance advisory lock first *only* for finance-mutating transactions; then existing Usage-controlled account/lane lookups under that lock; then actor or durable delegation roots (when mutable authority is prerequisite), payer/account association roots, actual resource/ownership roots (Campaign then independently governed Libraries), task/mission authority roots as part of the resource class, then ENT platform/account/grant/policy roots; then protected child/attempt and state mutations. Within each owner/class sort canonical primary keys. Do not acquire a task/mission lock later if it protects an earlier delegation predicate: classify it once in the actual consumer lock map. Only applicable anchors are acquired. Anchor means an actual owner-owned stable row (or reviewed equivalent), not a new central lock table. Discover child IDs while holding their stable parent; lock sorted independent Library IDs after freezing the mount relation under the Campaign anchor. Where a resource restriction has a separate row, protect its insertion/revision under that resource anchor. For all applicable grants, memberships, restrictions, task cancellation, resource or account associations, writers take the same affected anchors before mutation and hold them to commit; multiple-anchor writers use this order. A writer of only Campaign A or Library B does not take the finance lock, and no path may acquire it while already holding an authority row lock. If a business mutation actually needs both finance and domain writes it starts with the finance lock, never nests `Usage` under a prelocked domain tx. Use native `SELECT ... FOR UPDATE` (Drizzle `.for('update')` or parameterized `tx.execute`); after obtaining locks read current dependent rows with fresh statements at Read Committed, including absent-vs-empty state and current revisions. No query that merely reads stale joined snapshot before waiting. FK/implicit lock order must be verified with the actual domain tables; if impossible use an explicitly reviewed equivalent or hold integration. Scope read permissions in the dedicated paid role are only those needed for this protected check; PostgreSQL row-locking privileges must be proven, not solved by granting general domain write privileges to unrelated API/worker. No new role or DDL selected here.
6. **Time and cutoff:** evaluate expiration with authoritative DB UTC time sampled *after* waiting for locks (e.g. `clock_timestamp()`); not request time or transaction start `now()` as freshness proof. Bind permit deadline to grant, task, quote and other applicable fences and conservatively clamp at consume. Revocation commits before T2 -> deny, zero physical sends. T2 fresh acknowledged commit before competing revoke -> at most one bounded in-flight effect may proceed, later admissions refuse. Expiry between check and consume must prevent transmission (USG conservative hold/recovery if already committed). Lost commit acknowledgement -> no permit; readback cannot remint. Acknowledge database commit before permit issue; AI consumes exact permit synchronously at wire boundary. Never claim atomic external HTTP + SQL or that a committed authorized effect can be retracted. No replay or automatic new send on uncertain outcome. Financial settlement/recovery may proceed after permission loss only under the distinct authorized financial role, against the original immutable attempt; no disclosure or publication authority.

Same-transaction interface (specimen; actual source names later): `Usage` binds a SQL-only `checkCurrentAdmission(tx, storedOperation, exactAttemptBinding)` implemented by the actual consumer composition. It reads real current domain and ENT facts using owner functions and above locks, returns a typed checked binding/revision vector or explicit refusal; it cannot call Usage recursively, mutate eligibility, create a permit, or rely on externally provided authority. The implementation is not an arbitrary callback exposed to callers, a new policy service or a public `authorize` endpoint. USG owns transaction/commit and financial writes. The paid composition must demonstrate current read role/lock custody, same pool/transaction, complete scope coverage and stable lock ordering with two connections. Source-free AUTHZ E1 freezes obligations, not fictional native implementations. If account/authority schema or privilege proof is absent, integrated/funded admission stays disabled.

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
| Cross-account payer, forged operation grant, missing vs explicitly empty independent snapshot | Actual account association and required scopes checked under T2, no substitute payer; absent required source refuses even if all other grants allow. |
| T2 waits on revocation writer, and converse | Two DB connections, barriers on the same actual scope anchor; revocation commit first gives zero fake sends, dispatch commit first allows at most its single bound send, no next permit. Include concurrent new restriction insertion; unrelated resource update need not take finance lock. |
| Exhausted cumulative nonmoney limit; absent enforcement for an applicable rule | Admission refuses before T2; no counter reset on restart/retry; known charge with missing nonmoney evidence still settles money and blocks next send/delivery as required. |
| Permission loss after committed authorization | Recovery-only role settles exactly original attempt, no subsequent admission, resource read or publication. Lost ACK and expired permit zero fake sends, never remint. |

Tests at actual owner packages: small pure decision tests only where logic exists; real PostgreSQL integration for scoped queries, constraints and concurrency; HTTP integration proves mapping and no guard bypass; domain direct tests; offline provider transport sentinel proves zero physical sends on any denial. Fixtures use two distinct verified subjects and real bindings, no fallback permissive actor. Separate native qualification, no live/paid calls or schema edits now.

## 8. Evolution and construction boundary

| Horizon | Change pressure and smallest action |
| --- | --- |
| First solo Campaign/Library | Implement scoped owner operations in actual domain package and native guards in thin API composition. No AUTHZ package required. |
| First paid consumer | ENT pure restriction/eligibility renewal and actual current-grant lookup only if real requirement; Usage atomic recheck and C01, domain admission, no finance in AuthZ. |
| Shared play, reference sharing | Add domain-owned explicit membership/grants when product selects access semantics. Retain intact scoped grant, deny by default, current authority and revocation. No ACL graph today. |
| Staff support/admin | Separate selected staff authority, approval and audit; may justify dedicated package/library. No broad `admin` bypass. |
| Many interdependent resource types / query paths | Reassess CASL/RLS or relationship authorization against measured complexity, drift and consistency. No blanket future rewrite promised. |

**Selected E1 construction disposition (author recommendation):** AUTHZ is a source-free normative contract. After independent defense and owner ratification, promote actor/resource/purpose, scoped-query/transport, revocation and background boundaries into existing security/identity and stack-server/data technical owners; no package, schema, app modification, or generic grant engine. CAM/LIB/STO must implement their own protected operations and stable anchors when their schemas and actual entrypoints are designed. The first paid integration binds the concrete SQL-only seam above, verifies real account mapping, actual roles/row locks and nonmoney restrictions before C01. ENT E1 independently supplies a small pure eligibility evaluator, see companion; no invented production grant or new source consumer. Existing legacy policy exports and obligations remain until exact census/translation and accepted recovery custody. Native AuthN, browser-incarnation, C01/H01/H02, financial recovery, domain qualification and external activation gates retained.

**Author defense and review boundary:** explicit owner predicates are the mainstream baseline; no AuthZ package is necessary merely to supply an actor type, query predicate or framework guard. A single finance lock alone does not serialize independent authority mutations; stable owner scope anchors and ordered fresh reads are the smallest coherent added seam, not a generic transaction system. The first useful milestone is a reviewable permission contract plus separately reviewable pure eligibility scope. No indispensable outstanding reciprocal negotiation blocks those scopes after the coordinator directive. Detailed counterpart implementation, real schema/role/lock tests and actual account/grant custody remain integration gates. Complete tracked source census before legacy retirement, not a prerequisite to additive pure evaluator or source-free AUTHZ. Independent review of the exact published candidate, separate AUTHZ/ENT verdicts and explicit owner ratification precede canonical promotion or construction packets; no author self-certification. Do not review or implement a hypothetical full permission platform.
