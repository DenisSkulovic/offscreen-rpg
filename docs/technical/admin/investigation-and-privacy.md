# Admin read projections, search, provenance and privacy boundaries

Staff-facing admin reads are policy-scoped projections assembled from authorized source rows and explicit field allowlists—not a raw database dump, not an accidental full-row export, and not general free-text or cross-table search. The projection families, envelope conventions, relationship semantics, safe search rules, sensitive evidence hierarchy, freshness and deletion labels, and negative cases in the sections below are selected technical contracts and guarantees; they are distinct from the first-wave read paths presently realized in `packages/domain/admin/src/player-reads.ts`, `packages/domain/admin/src/situation-reads.ts` and `packages/domain/admin/src/diagnostics-reads.ts`, which return bounded envelopes and deliberately exclude raw prompts, passage bytes, payment or identity secrets, and unrestricted fuzzy search. Nothing here grants generalized multiplayer membership beyond the audited single-owner source, raw AI context via an ordinary projection, or any legal privacy promise.

**Status:** Selected technical target, 2026-11-14, for read projections, search, provenance and privacy. A first wave of scoped projections is realized in source (AD03/05/06/08 and OBS01/OBS06 synthetic; see [Current realization](#current-realization-source-verified-2026-11-27)); everything beyond it, including broad search and the full evidence hierarchy, is selected target, not implementation. Product owners: [Player 360](../../product/admin/player-360-and-support.md), [Gameplay](../../product/admin/gameplay-and-liveops.md), [AI Operations](../../product/admin/ai-engineering-and-investigation.md), [Trust & Privacy](../../product/admin/commercial-and-trust.md). Source reality: [baseline + post-AD appendix](./investigation-and-privacy.md). Wire shapes: [core-v1-contracts](./topology-and-authorization.md). Raw narrative / full capsule remain gated.

## 1. The problem to solve

Staff must find and understand customers without creating a universal "return database rows" endpoint. A unified record is a **policy-scoped projection over authoritative sources** rather than a replicated writable dossier. It must be truthful about who the subject is, who funded an operation, what was published, and which records could not be shown.

**Rule:** authorized source-derived information is not raw source access. Each projection's shape and field-level release policy is an explicit contract; an accidental `SELECT *` or `JSON.stringify(generation.input)` is a security bug. Today the realized projections are the first-wave subset listed under [Current realization](#current-realization-source-verified-2026-11-27); the other families in the table are target shapes.

## 2. Required projection families

| Projection | Expected minimum information | Deliberately excluded by default |
| --- | --- | --- |
| `AdminSelfV1` | Staff principal reference, status, effective permitted workspace families and session assurance/expiry | Secrets, internal policy internals, unrelated staff details |
| `PlayerSearchPageV1` | Stable player reference, safe account status, creation, narrowly permitted matching fields | Full email/profile, campaign title/prose, Trust records, unauthorized existence counts |
| `PlayerSummaryV1` | Identity reference, account state, permitted relationship counts, access status and verified timestamps | Raw OAuth identities, payment instruments, personal passages and hidden AI prompts |
| `PlayerCampaignPageV1` | Campaign reference, current **legacy-owner** relation or supported actual membership, metadata status/age, safe health label | Content titles/excerpts, other participants' private attributes |
| `CampaignOpsSummaryV1` | Committed revision, game clock/hold summary as authorized, publication status, source coverage, related operation IDs | Hidden mechanical rolls, private strategy, raw events/prose by default |
| `StorytellerOperationV1` | Task/generation IDs, kind, verified state, attempt/publication status, bounded error class, dates and coverage | Raw model inputs/output, source document bytes, secret directions |
| `UsageStatusV1` | Technical funded window/reserved/settled/uncertain counts and policy version when source-backed | Fictional currency, invented plan/pricing, a customer invoice |
| `CaseSummaryV1` | Case reference, state, assigned employee/team and *permitted* related subjects | Trust allegations, protected attachments or general private narratives |
| `AuditSummaryV1` | Actor, action class, target reference, decision/effect status and source | Unrestricted raw payloads/credentials; different audience for sensitive details |
| `ServiceStatusV1` | Source-backed provider/operation health, freshness, active incident and explicit unknown coverage | Fabricated 'healthy' when monitoring unavailable |

**Not supported currently:** real paid subscription summary, refund status, multiplayer membership, unrestricted case history. A missing source means `unsupported` or `unknown` per field, **not** fabricated `Free`, `not paying`, `no cases` or `none`.

### Envelope conventions

Recommended strict V1 contract concept (illustrative, not literal TS yet):

```text
AdminReadEnvelope<T> {
  subject: { kind, id, environment };
  version: 1;
  data: T; // only fields authorized for this endpoint
  observedAt: ISO timestamp;
  sources: [{ kind, sourceRef?, observedAt?, coverage, authorityLevel }];
  consistency: verified | delayed | partial | unavailable;
  limitations?: safe reason codes[];
}
```

A field exposed at all must have an explicit authorization/sensitivity policy. For data the employee is allowed to know exists but cannot see, use an appropriately safe `restricted` marker. For resources whose existence itself is protected, return an indistinguishable not-found/forbidden pattern **without confirming the record**. Do not leak presence through list totals, ordering, autocomplete, error details, titles, saved filters or SSE payloads.

## 3. Relationship semantics and current single-owner source

**Status mirror (provenance).** Mirrored from product [Player 360 and support, Status](../../product/admin/player-360-and-support.md) and [authority and governance, Status](../../product/admin/authority-and-governance.md), 2026-11-14, whose scope restrictions stay in place: player-safe reads and case anchors exist from the Admin wave; OBS06/07 Situation UI is synthetic or disposable-grant proof only; no production `support-investigator` grant for live workers and no full Turn Capsule disclosure is implemented. This records realization status only. It adds no grant and no disclosure, and does not widen what [topology and authorization](topology-and-authorization.md#authorization-claim-map) withholds.

The player profile is not identical to the payer or campaign owner. The target records account identity, participation/controlled character, campaign, payer, sponsor and allowance beneficiary as separate relationships.

**Current audited DB:** `story.ownerId` exists and normal story reads are owner-scoped. There is no observed generalized membership table in the audited composition. The V1 Admin campaign list may say `relationship: legacy-owner` and display verified metadata, but must not expose invented invites/characters or infer that `story.ownerId` pays the AI bill.

**Upgrade rule:** future multiplayer membership is a separately authorized source with visibility per viewer; adding it cannot retroactively treat every existing story as public to any staff who can see a related player.

## Current realization (source-verified, 2026-11-27)

Read-only source facts that separate what exists from the selected target in the sections around it.

- **Player reads** (`packages/domain/admin/src/player-reads.ts`): `PlayerSummaryV1` is projected from authorized rows only and never carries email, OAuth tokens, passages or payment fields; its source is `story.legacy-owner` with an `unsupported` limitation, and the campaign figure is `legacyOwnedCampaignCount` derived from `story.ownerId`. Player search is an exact-reference finder: an unauthorized, missing or empty reference returns an empty page, not a distinguishable denial, and the page size is clamped. HTTP: `admin/players`, `admin/players/:playerId` (privacy 404 on deny), `admin/players/:playerId/campaigns`.
- **Audit reads** (`audit-reads.ts`): page size 20; a closed allowlist of safe event kinds (session enter/denied/exit, bootstrap, access denied/checked, case created/assigned/status); unknown kinds are omitted rather than echoed with raw payload. HTTP: `admin/audit` (`audit.events.read`).
- **Other scoped reads**: usage (`usage-reads.ts`), campaign operations and operation detail (`diagnostics-reads.ts`) and the case-scoped campaign situation (`situation-reads.ts`, OBS06 gate).
- **Case storage** (`case-writes.ts`): `admin_case` and link rows with a caller-supplied idempotency key (replay returns the original case); create, assign and status changes append an `admin_audit_event`. In this realization the audit append follows the domain insert as a separate statement, not inside one explicit transaction, so the section 4 same-transaction guarantee in [commands and audit](commands-and-audit.md#4-state-owners-and-transaction-guarantees) is a target for these paths, not demonstrated here.
- **Absent**: free-text/fuzzy search, exact email/contact lookup, raw narrative or prompt reads, export, membership-aware relationships and any write beyond case create/assign/status.

## 4. Read model ownership, assembly and missing data

- **PostgreSQL** owns account identity references, story/campaign metadata, committed state/receipts, generation status and technical usage allocations presently recorded.
- **Document store** owns canonical passage/source bytes where moved there; the basic Admin must not fetch these for a search result. Read sensitive source only through separately authorized, purpose-bound endpoint and capture its source version.
- **Commercial/payment provider (future)** owns payment settlement; Admin local effective access comes from verified entitlement/allowance decisions and provider reconciliation, never generic tier label.
- **Support/helpdesk (future)** owns inbound contact where integrated; native case links/actions stay coherent under an explicit source authority.
- **Telemetry/incidents** may be aggregated/delayed; an unavailable observer cannot assert absence of spend or defects.

If authoritative source A and derived source B disagree, show conflict or prefer A with an explicit explanation and observed time; do not silently overwrite B into a new fake business fact.

Metadata query and projection must use bounded reads and indexes suitable for thousands of accounts. Never load every passage, participant or generation to compute one player summary. Page by stable cursor with validated filters, bounded sizes and consistent source version semantics.

## 5. Safe search and cross-entity navigation

Start with explicit stable account/campaign/operation IDs and narrowly permitted filters. Exact email/contact search is **sensitive identity lookup**, not part of the base Reader package. Fuzzy global text search on private narratives is out of initial scope.

Every list:
- enforces actor, capability, environment, resource/assignment scope **before returning** results or counts;
- has a bounded page size and stable pagination, including stale/deleted subjects;
- renders only authorized snippets, linked counts and subject types;
- rechecks access on a detail fetch even if an earlier result/deep link was visible;
- exposes export as a separate capability, never "download current search";
- does not reveal another player's campaign through a shared-character or payer relationship.

The global Command Center and specialist workspace search use the **same Admin application projection policy**, not two different ad hoc query utilities.

## 6. Sensitive evidence hierarchy

Investigation reads and redaction are owned here; grant withholding (no raw prompt, no cross-tenant read) is the [authorization claim map](topology-and-authorization.md#authorization-claim-map).

| Class | Example | Default handling |
| --- | --- | --- |
| Operational noncontent | Current request status, timing/error code, cost estimate and source reference | Scoped staff read |
| Protected identity | Name/contact/recovery information | Additional identity read permission and purpose |
| Narrative text / source evidence | Player dialogue, exact passage, participant-private scene | Separate purpose-bound sensitive access, audited before release |
| AI context / model output | Raw prompts, retrieved passages, model raw completions | Separately gated from ordinary AI-operation metadata |
| Confidential Trust/Privacy | Reports, witnesses, data-rights verification and policy reasoning | Restricted specialist case audiences |
| Financial records | Payer identity, transactions, refunds and settlement data | Commercial/finance authority; no payment instruments to general Admin |
| Credential/security secrets | Session cookies, OAuth tokens, API keys, raw verification tokens | **Never** included in general Admin projections or logs |

Even `story_public_event` means published to an authorized game audience, **not publicly readable by staff**. Titles/summaries can be private narrative content and require the relevant sensitivity check.

A grant to inspect a specific narrative cannot become general export access or permanent access to the source-document store. Selected evidence must retain audience/sensitivity labels if linked into a case, alert, transcript, generated summary or sandbox.

## 7. Freshness, deletion and historical coverage

Use explicit statuses: `current`, `observed_at`, `stale`, `estimated`, `partial`, `unknown`, `unsupported`, `restricted`. Do not conflate these with domain lifecycle states like pending/running/failed.

- Missing current telemetry `unknown` rather than zero.
- Owner-scoped public events may have `coverage: since-enabled`; do not promise an exhaustive historical event feed.
- Provider cost estimate may differ from billed amount.
- A completed pending technical operation is not the same as a released player passage or consumed commercial credit.
- Legitimate erasure/retention may make old evidence unavailable; records say why, as permitted.
- Summary/projection caches must be scoped to **operator principal, session authorization epoch, resource and permitted fields**, with short lifetimes and complete revocation invalidation. Server SSR and proxy use no-store.

## 8. Negative proof matrix

1. Staff with player-summary access reads `PlayerSummaryV1`: no raw email/token, private passages, hidden role, or raw generation JSON.
2. Same staff guesses a restricted account ID: no existence, count, title or status leak through error or timing-dependent response.
3. Engineer can view an operation but not `ai.context.read`: redacted timeline shows statuses yet refuses raw inputs/outputs even via source hyperlink.
4. Campaign owned by Alice includes Bob private content in future multiplayer: Alice's support-case scope does not unlock Bob's separate account.
5. `story_public_event` title contains secret story prose: search/summary cannot use it as a harmless metadata label.
6. Source lacks subscriptions: response signals not supported, not `free` or `no payments`.
7. Revoked staff refreshes old tab: all new Admin reads fail and Query cache is purged; stale SSR RSC never crosses identities.
8. Pagination across restricted resources does not leak hidden counts or allow different permissions between page and detail.
9. Cross-processor erasure is partially complete: the operator sees source-dependent pending, not "all copies deleted."
10. No trustworthy cost observations: dashboard says unknown even if last cached number was zero.

These conditions precede richer account/CRM functionality.
