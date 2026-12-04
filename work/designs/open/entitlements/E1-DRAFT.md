# ENT-D01 | E1 working design: capability eligibility, not expense custody

**Standing:** coordinated author proposal, not frozen or ratified; no implementation, migration, grants or calls authorized. Repository `DenisSkulovic/offscreen-rpg`, `main` observed `ce7650b27cbaaa959678e13d92ee92c36936f716`. See [combined AUTHZ responsibility, enforcement and proof model](../authz/E1-DRAFT.md) and [counterpart offers](../authz/COUNTERPART-SEAMS.md).

## 1. What current source actually does

`packages/commerce/entitlements/package.json` has three exports (`./policy`, `./resolution`, `./dispatch-authority`) compiled under `dist/src/`; Zod 4.6.5 runtime, config/typescript/types-node dev deps. Existing unit scripts build then run `node --test`. `pnpm-lock.yaml` contains the workspace importer, with no downstream declared `@offscreen/entitlements` occurrence. Models, Agents, Storyteller Developer, API, worker, web, DB and verification manifests inspected without declared ENT dependency; Usage workspace absent. Code search returned incomplete, so no complete tracked-source census is claimed. Before deletion run a frozen/current `git grep -n -E '@offscreen/entitlements|resolveEffectiveUsagePolicy|effectiveUsagePolicySchema|assessOwnerGrantAvailability|storytellerCurrentOwnerGrantRowSchema|storytellerCurrentPlatformPolicyRowSchema' HEAD -- apps packages tools scripts infra` and inspect results, including dynamic imports, export subpaths, fixtures and historical references. Repeat against current main before any source construction; no removal now.

| Module/anchor | Current facts | Decision proposal |
| --- | --- | --- |
| `src/policy.ts` `usageEntitlementProfileSchema`, `usagePolicyRestrictionSchema` | Strict text-specific profiles, allowed routes/funding modes, limits and fixed/rolling windows; versions and strict schemas. | Keep validation and restrictive eligibility meaning. Monetary limits, cumulative metering/windows and funding authority belong to Usage; task ceilings to actual LLM/domain owners. Keep legacy decoding/meaning until custody resolved. |
| `src/resolution.ts` `resolveEffectiveUsagePolicy` | Validates all contributors, any disabled denies, routes/funding intersect; minima for counts and bigint money; recovery precedence; windows with provenance. | Keep intersection/no widening and provenance. Do not carry financial resolver as a second accounting owner. Cross-layer minima may create request/operation consistency failure at final parse; distinguish known denial from malformed/unavailable input; no permissive fallback. |
| `src/dispatch-authority.ts` `storytellerCurrentPlatformPolicyRowSchema`, `storytellerCurrentOwnerGrantRowSchema`, availability helpers | Storyteller route map, exact grant user/account/run, operator and approval, enabled/expiry/revocation, references and revisions; no DB lookup or physical send. | Preserve explicit real identity/grant/expiry/revocation and historical meaning. Route/model/price catalog -> AI/Usage as agreed. Final physical permit -> Usage only. Pure helper's default host `new Date()` cannot establish authoritative transactional time. |
| `test/unit/policy.test.ts`, `test/unit/resolution.test.ts` | Six named tests each (12 total by source inspection), partial override, bounds, bigint money minima, disable/route/funding denies, provenance, reasoning clamp. No dispatch-specific test in tree. | Preserve discriminating tests for semantics retained; transfer financial or LLM invariants to actual owners, never silently delete coverage. Add current subject/scope/expiry and malformed authority negative tests. NOT RUN. |

Historical `CONTRACT.md` and `docs/technical/platform/spending-and-entitlements.md` preserve separate facts/valuation/entitlement/allocation/funding, all required scope snapshots (empty != missing), existing windows and narrower grants, exclusive legacy cutover, known/unknown liability and independent funding constraints. Those contracts refer to retired Usage/Storyteller code and historical SQL. Source retirement is not deletion of durable records or accepted safety guarantees. No reinterpretation of V1 serialized data, no silent default-to-allow, no dropping old constraints or resetting historical money. USG must explicitly map old policy and recovery before active replacement; no source retirement merely because no manifest consumer was found.

## 2. Selected responsibility and scope

Retain distinct eligibility ownership from object authorization and money; keep the existing commerce workspace rather than merge into an unneeded AUTHZ package. It answers whether a trusted subject currently has an explicit capability grant under all required restrictions. Does not decide story ownership, publish results, calculate tokens/price or reserve funds. No generic policy engine, registry of arbitrary policy strings, new service, Stripe, plans, flags service, automatic grants, or admin UI. Modality-neutral capability vocabulary, closed at the consumer, e.g. `text.generate` first; `image.generate`/`video.generate` are future examples only. Do not enable a capability merely by adding its identifier. Trusted route/alias may be an explicit restriction where selected by AI/Usage; unknown route or grant cannot fall back to another paid model. Nonfinancial capability examples such as export remain future product decisions.

Proposed pure interface (names illustrative, frozen only after counterpart convergence):

```ts
type EligibilityRequest = Readonly<{
  subjectId: string;      // real verified subject; exact account mapping pending
  capability: 'text.generate'; // initial closed supported set, no arbitrary names
  routeId: string;        // trusted selected catalog alias; required for route-bound text
}>;
type EligibilityResult =
  | { kind: 'allowed'; evidence: { grantId: string; grantRevision: number;
      platformRevision: number; restrictionRevisionIds: readonly string[] } }
  | { kind: 'denied'; reason: 'missing' | 'disabled' | 'revoked' | 'expired' |
      'subject_mismatch' | 'scope_mismatch' | 'capability_not_allowed' | 'route_not_allowed' }
  | { kind: 'unavailable' };
// Pure evaluate with validated complete current authority and authoritative time.
resolveEligibility(request, currentAuthority, decisionTime): EligibilityResult;
// If persisted current grants are selected, same executor as owning transaction:
readCurrentEligibility(tx, request): Promise<EligibilityResult>;
```

Names and representation are not runtime exports. Evidence is provenance, not a bearer token, financial permit or reusable proof of current permission. Only trusted owning operations may call this seam; validate all external/loaded inputs; request subject and scope must match authoritative row identities, not arbitrary supplied snapshots. Distinguish entitlement beneficiary (initial user or actual account) from payer (Usage), actor (AuthN/operator) and durable work execution identity. Better Auth `account` is OAuth, not commercial account. Do not invent tenant or run IDs. Exact beneficiary identity and mapping to Usage's payer/account are indispensable freeze decisions with USG. No account table or fake plan before selected real consumer. In a provider-free first fixture, synthetic grant facts may exercise pure contract only; no production default or actual grant.

### Decision algorithm

1. Resolve exact trusted subject, capability and route from admitted operation; require current platform authority and applicable subject grant plus each independently mandatory restriction source. A missing required source is not an empty source. Validate bounded strict schemas, known vocabulary, subject/scope/route binding, positive monotonic revision and valid time. Malformed/unavailable authority fails closed, not a guessed grant; distinguish unavailable store from known missing grant.
2. Require enabled grant, not revoked, not expired (expiry boundary inclusive, `now >= expiresAt` denies); explicit non-expiring policy only if selected, never null-as-unlimited by accident. Use DB time under transaction when durable decision; injected explicit finite time for pure test. Require matching platform allowance and grant. Restriction layers may disable or narrow the eligible route/capability set; never union independent actions/scopes or create new permission. Missing/unknown capability denies. No implicit funding mode selection.
3. Allowed result records exact contributing revisions, subject, route/capability on operation evidence; capture current trusted policy, not client cache. Usage/LLM use current eligibility and applicable independent budget/task constraints. A revision change or grant revocation invalidates stale captured permission for a new effect; require explicit new admission, no auto-upgrade/rebind. Current read and protected admission share serialization where revocable authority participates. Recovery of already committed/possibly charged attempt uses original facts; no new send authority.

### Authoritative storage (conditional candidate, not schema approval)

Prefer no new tables for a pure eligibility component. If a real first paid consumer requires independently revocable durable grants, ENT owns a minimal typed table/revision relation keyed by actual subject + capability (and explicit scope if existing requirements require narrower per-operation grant). One current effective grant per selected subject/capability/scope for E1; no overlapping plan union or implicit unlimited defaults. Candidate fields: stable grant ID, verified beneficiary FK to the actual subject owner, explicit capability and permitted route set or one route binding, enabled/revoked/expiry, monotonic revision, issuing authority/approval and recorded time. Platform allowed capability/routes and restrictions require one authoritative current source (existing trusted config if immutable for admitted scope, or DB revision if hot change must serialize); no separate shadow store. Mandatory scope rows must exist even when deliberately empty. Persist immutable relevant revision/evidence on admitted operations; grant change appends authoritative attributable audit, no grant or budget history loss. Exact DDL, check/unique constraints, FK deletion, revision lifecycle, grant creation/revocation writer permissions and common lock order are conditional on real subject, product and Usage decisions. No generic `(resourceType,resourceId)` polymorphic grant table. ENT owns entitlement writes; Usage may read via owning function in same native tx, never writes eligibility table. No staff grant catalog is authorized.

### Placement and dependency

Pure `@offscreen/entitlements` stays transport-agnostic, no AI/Usage/domain dependency. Candidate minimal source tree for an agreed construction scope:

```text
packages/commerce/entitlements/
  package.json               # preserve name; actual exports reconciled after caller/history proof
  src/index.ts               # curated new eligibility interface (only if construction selected)
  src/eligibility.ts         # strict intersection and outcomes, no money or SDK
  src/db/tables.ts           # ONLY if actual durable grant scope selected
  src/db/queries.ts          # ONLY if actual durable grant scope selected
  test/                      # retained/mapped discriminating tests and new scope cases
```

Legacy `policy.ts`, `resolution.ts`, `dispatch-authority.ts` and subpath exports remain until agreed source and history custody; the eventual minimal target is not authority to delete. Native Drizzle/DB dependency only when actual persistence introduced. No added third-party policy library. Domain consumes ENT and Usage independently; Usage can call ENT current lookup with shared transaction executor, not the reverse. Models and LLM do not parse plans, grant themselves authority or infer eligibility from provider/model text. UI may receive safe advisory eligibility only, no cached authority.

## 3. Restriction ownership: proposed keep/move map for coordination

| Rule/fact | Sole target owner |
| --- | --- |
| Explicit capability grant, allowed capability/route intersection, revocation, expiry, beneficiary | ENT; actual payer scope mapping with USG |
| Route alias, provider/model, stable version and transport override validation | AI/Models; catalog not grant |
| Per-task schema/semantic validation, deadlines, retry eligibility, task input/output bounds | LLM/domain; only narrow authorization |
| Actual financial ceilings, budgets/windows, independent scope snapshots, reservations, physical attempt authority, settlement/recovery | USG; authoritative cumulative counters and conservation |
| Domain state/version, private resources, tool permission, proposal admission | CAM/LIB/STO |
| Billing, payments, tiers, credits, tariffs | Separate future commerce designs; not E1 |

Historical V1 mixes the categories. No mechanical move until USG maps every previously binding constraint, including money minima, funding modes, fixed/rolling windows, independent snapshots, task counts, recovery precedence and provenance. Multiple owners may apply different constraints conjunctively; do not duplicate authoritative mutable state or let a change in one owner silently erase another. Existing entitlement grant schema is historical evidence; current source does not prove active grants.

## 4. Representative outcomes and proof

| Scenario | Expected |
| --- | --- |
| Explicit grant to subject A, platform allows exact text route, all restrictions satisfied | Eligibility allows; still no provider call without object/effect admission and Usage. |
| Subject B presents A's grant ID, or actor A supplies payer B | Deny binding, no model call. No inferred commercial account. |
| Grant allows text, request image or unknown route | Deny. No implied media or fallback. |
| Grant route set wider than platform or narrower restriction | Intersection only. Restriction cannot re-enable disabled platform. |
| Missing required restriction vs intentional empty | Missing/unavailable refuses; explicit empty has no added restriction but cannot create grant. |
| Revoked, exactly expired, disabled, malformed time, stale revision, failed DB lookup | Fail closed; deterministic bounded outcome; no fake permit. |
| Balance present but grant absent; grant present but budget exhausted | Both refuse paid dispatch for distinct reasons. |
| Revoke before dispatch admission vs after committed attempt | First denies; latter blocks future admissions and settles known/unknown original exposure. No refund/reset/resend by eligibility. |
| Valid/charged but invalid generation, or revoked after generation | Original Usage liability preserved; Campaign rejects unauthorized/stale effect. |
| Legacy budget restriction omitted from translated grant | Refuse/hold cutover; prove all previous applicable financial obligations remain enforced by USG, not dropped. |

Proof layers: existing tests inspected only; pure fixtures for eligibility/strict narrowing, current/invalid/missing distinctions and scope/expiry; real DB tests only when table selected (cross-subject, duplicate, FK, two-connection revoke vs admit, audit/rollback, DB time); joint provider-free Usage/LLM transport sentinel for zero send and stale permit; legacy compatibility/custody and current source census before export retirement. Native and funded qualification separately authorized. No runtime tests, grants, SQL, provider calls or paid work here.

## 5. Evolution, sequencing and gates

Now: defend independent resource/eligibility authorities and the proposed pure core; finish actual source/reference census and counterpart convergence. Next after independent review/ratification: canonical contract promotion and exact bounded packet only if real consumer seam and historical disposition decided. First paid path dependency may justify a single small ENT construction with current grant data, native SQL and joint proof; no speculative grants/table before that. Future paid media adds an explicitly selected capability and modality-specific task/financial policy without changing eligibility semantics. Shared subscriptions/entitlements/credits require product authority and a defined precedence/expiry/replay model, not an automatic plan or widening. Staff grant issuance and commercial operator powers need actual authorized product decisions. Preserve C01/H01/H02, native AuthN and all financial recovery gates. Coordination pending; neither dossier ready for architecture freeze or source construction.
