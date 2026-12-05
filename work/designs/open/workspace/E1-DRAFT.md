# WSP-D01 E1 | Private durable working files

**Standing:** owner-launched 2026-12-05; author's investigation draft, not independently defended, frozen, ratified, ready or commissioned. Repository `DenisSkulovic/offscreen-rpg`, `main`, inspected `6142776f9b05aa74cbaad4777c3922ea8006d43d`; remote inspection only, local changes unobservable. No runtime source/schema, deployment, provider or live resource mutation. Counterpart offers below are not agreements. [Prepared dossier](README.md) remains the scope authority.

## Selected evolution (proposed)

A small private, restart-surviving working namespace with ordinary text files and directories. A document analyst can open a namespace, keep notes and drafts, edit and read them, select exact outputs and discard the working area. A creative consumer can do the same, separately consult authorized pinned references, and hand selected exact bytes to its own publication authority. No game vocabulary or agent types in Workspace. No new service, Worker, filesystem mount, host file access, sandbox, search/index, binary support, document-version engine, collaborative editor or permanent drive. No automatic publication. Text files are ordinary Unicode text (including Markdown, JSON, source text); merely storing source does not execute it.

The prepared package candidate `packages/platform/workspace` is appropriate: application service owning a narrow file-oriented state authority, not a foundational filesystem SDK or game package. Existing source at baseline has no Workspace or Library manifest under `packages/platform/` (only AuthN). The package is independently useful without either Library or Agents. Initial persistence: native PostgreSQL using current Drizzle and `@offscreen/db`. No additional third-party runtime dependency for the selected operations. A disposable process-local note can remain in the caller's memory; E1 has one durable storage mode, not a second volatile backend. Durability ends at the admitted workspace lifetime; 'scratch' means provisional intent, not magically transient storage.

## Professional baseline and evidence

Mastra primary docs [filesystem](https://mastra.ai/docs/sandbox/filesystem) and [Workspace introduction](https://mastra.ai/blog/introducing-mastra-workspaces), inspected 2026-12-05. Exact upstream `mastra-ai/mastra` main `0b8d63de18de4f115dce8103b89693bdd4789e3d` (2026-12-05 06:20 UTC; source snapshot, not an installed version). [WorkspaceFilesystem](https://github.com/mastra-ai/mastra/blob/0b8d63de18de4f115dce8103b89693bdd4789e3d/packages/core/src/workspace/filesystem/filesystem.ts) supplies file/directory operations, optional lifecycle, provider metadata, bytes/text and `expectedMtime`; [local provider](https://github.com/mastra-ai/mastra/blob/0b8d63de18de4f115dce8103b89693bdd4789e3d/packages/core/src/workspace/filesystem/local-filesystem.ts) contains paths/read-only checks and symlink handling; [write lock](https://github.com/mastra-ai/mastra/blob/0b8d63de18de4f115dce8103b89693bdd4789e3d/packages/core/src/workspace/filesystem/file-write-lock.ts) has in-memory promise queues and timeout races, not evidence of cross-process transactions; [exports](https://github.com/mastra-ai/mastra/blob/0b8d63de18de4f115dce8103b89693bdd4789e3d/packages/core/src/workspace/index.ts) include workspace, sandbox, composite FS, tools, skill and LSP integration. Adopt ordinary file vocabulary and separation of file access from execution. Do not copy their entire provider contract or imply they lack other supported persistence mechanisms. A provider adapter would still need our scoped authorization, SQL effects, lifetime and receipt semantics.

| Alternative | Strength | Why not initial target / reversal trigger |
| --- | --- | --- |
| Mastra Workspace + LocalFilesystem or remote FS | Supported file tools, read-only and composite sources, optional sandbox | Local host containment and mtime do not settle distributed authorization, exact retry/commit and quota. Remote FS does not eliminate application metadata and effect transactions. Reconsider if actual executable/file-tool requirements warrant a maintained provider. |
| [Deep Agents JS backends](https://reference.langchain.com/javascript/deepagents/backends) | State, persistent StoreBackend, direct filesystem, composite routing | Good division of lifetimes and storage; another agent harness/store is not warranted for a framework-independent capability. Docs-level comparison, no native proof. |
| [Turso AgentFS](https://github.com/tursodatabase/agentfs) | SQLite file system, SDK and audit trail, portable snapshot | Credible future native workspace when actual filesystem/exec semantics needed. A second durable store or per-namespace database needs isolation, lifecycle and transaction integration. README evidence only. |
| [Daytona](https://www.daytona.io/docs/en/file-system-operations/) / [persistence](https://www.daytona.io/docs/en/persistence/) | Real isolated sandbox, persistent filesystem | Not necessary for Markdown/notes; extra compute, resource lifecycle and attack surface. No provisioning or pricing assumption. |
| Node `fs` with dedicated directory | Native, simple in single local process | Physical containment, symlinks, shared volume, crash/rename/durability, cross-process locks, transaction/readback with ownership are real work. [Node fs docs](https://nodejs.org/api/fs.html) warn about overlapping writes and best-effort cancellation. No physical directory required by selected consumers. |
| Object storage + mutable SQL pointers | Scalable large payloads and immutable content | Existing object API only conditional create and bounded get, no deletion/overwrite API; changing small drafts would accumulate uncollectable objects and complicate atomic receipt/recovery. Reconsider for measured larger/binary artifacts after custody/cleanup design. |
| PostgreSQL rows for bounded text | One native transactional authority for metadata, body, CAS, receipt and quota | Selected for E1; deliberately not an OS filesystem. Need native proof, growth/retention bounds. |

Knowledge receipt: the repository knowledge index and concrete architecture/data/security rules inform this investigation; individual knowledge packs were not fully reviewed. Architecture decision-space / durable operations / security and trust concerns drive separation of mutable authority from immutable published knowledge, native row locks rather than process locks, authorization before reads and mutations, bounded exact-effect retry. A real POSIX process consumer or sustained large/binary artifact workload can reverse the storage choice; do not anticipate it with a provider interface. The direct application code enforces domain-specific bounds and scope, not a replacement ORM or general-purpose VFS.

## Actual predecessor facts and gates

All repository paths below at `6142776f9b05aa74cbaad4777c3922ea8006d43d` unless explicitly otherwise.

- `packages/foundation/db/src/database.ts` (`f38e442b9b443177ed6c99ce93eb09a0302eba4f`): `createDatabase` exposes native `db` from `drizzle(pool)` and native transactions, no wrapper. Use existing pool. `src/index.ts` exports `Database` and composition. PostgreSQL/Drizzle transaction patch is an existing prerequisite; no test rerun here.
- `packages/foundation/object-storage/src/object-storage.ts` (`31c349a68ab693b3e2a7f45d4c678852ed0a4038`): `putIfAbsent`, `get` only; 32 MiB hard ceiling; physical bytes not authority, `already-exists` not equality. No mutable-draft history or deletion available through this interface. `packages/foundation/text-versioning/src/text-versioning.ts` (`455bb6c699af0f77351486af4e16dfc6cea6ad74`) implements immutable `create/revise/read`, bounded admission and uncertain-write verification, no head/authorization/publication. No mandatory edge from Workspace to either; immutable consumer handoff may reuse them under Library's own contract. Native storage activation not inferred.
- `tools/db-migrations/src/registry/index.ts` (`93140acacc9f063fd01238125573d831d58e1b38`) currently exports auth and usage registries. A later commissioned SQL package needs its tables registered in the single application migration stream and precise runtime grants. No new registry engine or migration now. No broadened finance privileges.
- `docs/technical/platform/security-and-trust-boundaries.md` (`d6de930c234bbf0303580c81db6cf62edc0a44b4`) contains source-free owner-ratified AUTHZ E1 (`d20fd36e0352692ede07593d44452aa7c4908ff6`): resource owner authorizes exact action/purpose and fresh scoped SQL; no generic IAM. AUTHZ-M01 delayed disclosure/Workbench privacy and M02 lock/role integration remain gated. Old examples are historical; not current domain code.
- `packages/ai/agents/src/tools/local-tool.ts` (`6a14b7a2e369db284f645724c865c3c42ac1dcca`): `LocalOperation` receives input, abort signal and effect observer; `InvocationContext.effectKey` private; `known-no-effect`, `known-applied` and `unresolved` facts. `composition/bindings.ts` (`4b6e5a815cc9c3d2ff543b3b61476d2a2f09e4b8`) rebuilds from trusted admitted scope. This is source inspected, not real Storyteller authorization, durable host or funded integration. Wave IV 29/29 native provider-free fixture acceptance was reported in preparation, not rerun. Workspace does not import any Agents types.
- Historical [combined vision](../library-and-workbench/VISION.md), guidance and API expectations are requirements input. Binding [product intent](../../../../docs/product/storyteller/library-and-workbench.md) preserves mission-private durable preparation, scratch never selectable, explicit selected sealed candidates, pinned independently authorized references and single atomic Campaign admission; uncertain publication resolved from authoritative evidence. Separate responsibilities rather than revoke those guarantees. Actual Storyteller/Library/FND dossiers at baseline are prepared only; all seam offers provisional.

## E1 contract and invariants

| Concern | Proposed E1 |
| --- | --- |
| Namespaces | Stable caller-assigned UUID `workspaceId`; stable trusted UUID `custodianId` (quota boundary) and `scopeId` (private authorization boundary) both exact. One root per ID, owner/scope/lifetime immutable. Access mode is trusted per-operation admission, not a persisted sharing grant. Multiple independent roots allowed within custodian cap. IDs are never authority, never chosen by model. No sharing/transfer/staff access. |
| Permission | Trusted consumer binds current authorized principal, resource, action, purpose and execution fence. Workspace checks exact custodian/scope/root in every operation; foreign and absent use same concealed outcome. Caller derives scope through its real resource owner, not a free-form request; revocation serialization must be proved on same native transaction when external state matters. Human consumer may bind its own authenticated private resource; mission scope is not a player's file drive. |
| Paths | Relative canonical case-sensitive ASCII slash-separated paths; 240 chars, 8 segments, 64 chars/segment. Reject rather than normalize absolute paths, `..`, `.`, empty segments, backslashes, controls, percent escapes, drive prefixes, leading dots and trailing space/dot. Empty string only implicit root for navigation. No symlink, hard link, alias, mount, OS path, executable bit or storage key. No URI decoding inside owner. Exact text Unicode; non-ASCII names deferred until an actual need. |
| Ordinary ops | `createWorkspace`, `list`, `read`, `mkdir`, `write`, `remove` (file or empty directory), `readSelected` (coherent bounded exact current versions), `discard`, `purgeExpired` (trusted lifecycle only). `write` is complete replacement/create; an edit is read + exact compare-and-swap replacement, not a new patch language. Directory parent must exist; no recursive ordinary delete or implicit parents; no rename/move in E1 (later explicit if needed). |
| Metadata | Path, kind, byte size, last-change stamp; no stable identity independent of path or rename guarantee, no automatic history. A workspace-wide monotonically increasing integer stamps each successful mutation, so delete/recreate never reuses a version. Directory membership is current path semantics; list page cursor has workspace revision. No game tags or secret material. |
| Bounds (proposed) | 256 KiB/file exact UTF-8 bytes, 512 entries (directories count), 8 MiB/workspace file content, list at most 100 direct children per page, selected read at most 8 files / 1 MiB aggregate. Bound DB statement/lock deadlines and caller concurrency separately; model tool input/output may be much smaller. 2,048 ordinary committed mutations per root + reserved discard receipt; per custodian at most 8 unexpired open roots and 32 retained roots (including closed/expired). Limits not measurements; recheck first-consumer workloads. Global platform admission/bounded SQL pool remain outside per-custodian quota. |
| Lifetime | Caller chooses fixed absolute expiry, suggested 24 h, max 7 days from initial admission. No implicit renewal. Read/write cease at expiration; discard closes root and removes working rows in one transaction. Committed mutation receipt metadata retained through expiry + 24 h replay window; cleanup physically deletes bounded expired roots and child rows, never Library data. Expiry is access cutoff, not a physical-deletion SLA. Existing trusted consumer initiates bounded cleanup or separately authorized maintenance; no new scheduler/worker by default. Capacity refusal if cleanup lags. Durable retry horizon must fit lifetime and replay window; no guessing after expiry/purge. |
| Errors | Strict validated inputs; fixed safe codes (`not-found`, `not-directory`, `exists`, `not-empty`, `stale`, `invalid`, `too-large`, `quota`, `closed`, `expired`, `read-only`, `busy`, `unavailable`, `operation-conflict`, `unknown`). Foreign concealed as absent. Raw driver error, row content, credentials, host paths and hashes of private data not projected/logged. |

Read-only reference sources: E1 deliberately does NOT implement a mount namespace. Workspace's `list/read` can be exposed alone as an application read-only projection; no mutation binding in that projection, direct owner operations still enforce scope/action. Pinned external source reads use separately bound consumer operations with Library checking each authorized exact view. A presented reference path never resolves into writable Workspace, and a workspace write never reaches a source. If actual unified browser/agent navigation is necessary, the consumer can combine the two lists with a clear source identity; no generic mount abstraction until demonstrated. No arbitrary caller-provided provider or external URL.

### Representative TypeScript (design specimen, not installed)

```ts
// Trusted server-only context. The caller has performed current domain admission
// in the native transaction, including relevant resource/Run fence locks.
type Scope = Readonly<{
  custodianId: string; scopeId: string; workspaceId: string;
  access: 'read-only' | 'read-write' | 'lifecycle';
}>;
type Entry = Readonly<{
  path: string; kind: 'file' | 'directory'; stamp: number; bytes: number;
}>;
type ExactFile = Readonly<{ path: string; stamp: number }>;
type FileBody = Entry & { kind: 'file'; text: string };
type Mutation =
  | { kind: 'mkdir'; path: string }
  | { kind: 'write'; path: string; expected: number | null; text: string }
  | { kind: 'remove'; path: string; expected: number }
  | { kind: 'discard' };
// null means create-only, never an unconditional overwrite.
// Mutation IDs are stable caller-owned IDs derived from an admitted effect.
// Native DB tx type is derived from Database['db'], not a new transaction wrapper.
// Conceptual signatures (exact imports/exports refined at freeze):
// createWorkspace(tx, scope, { expiresAt }): Promise<CreateResult>
// list(tx, scope, { directory, cursor? }): Promise<ListResult>
// read(tx, scope, { path, expected? }): Promise<ReadResult>
// readSelected(tx, scope, { files: ExactFile[] }): Promise<SelectedResult>
// mutate(tx, scope, operationId, mutation): Promise<MutationResult>
// purgeExpired(tx, authorizedCustodian, limit): Promise<CleanupResult>
```

These are owner operations within a supplied native transaction; no independently nested transaction or network operation. Ordinary CLI/service code directly opens `db.transaction` and supplies its authorized private scope; the Storyteller consumer obtains/rechecks mission permission/fence first in the same transaction. The transaction boundary, not a TypeScript brand, makes revocation/commit guarantees real. The consumer must not report success until the native transaction is acknowledged; on ambiguous commit it retains the same operation identity and canonical input for reconciliation. Public mutation input is strict Zod discriminated union; scope, operation IDs, lifecycle calls are trusted binding parameters, never model input. A bounded read-only adapter binds only read/list and enforces action policy in trusted transaction. Owner operations check the trusted access discriminator: read-only permits list/read/readSelected, read-write adds ordinary mutations, lifecycle permits create/discard only. Cleanup uses separately admitted custodial context. Deny action mismatch before effect/read disclosure; a discriminator is not proof of actual authority or fence. No generic IAM framework or new session token type.

Path/text specimen independently executed in a disposable container, Node 22.16.0 and TypeScript 5.8.3 (not repository pinned Node/TS; no actual package or DB). 36 positive/negative checks PASS, including CR/LF path refusal, traversal, backslash, percent escapes, depth/length, accepted uppercase and lowercase path characters, root, multibyte byte ceiling, empty text, unpaired surrogate, NUL. No claim of SQL, authorization or retry proof.

```ts
const segment = /^(?:[A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9._ -]{0,62}[A-Za-z0-9_-])$/;
const alphabet = /^[A-Za-z0-9._ /-]+$/;

function isPath(value: string, allowRoot = false): boolean {
  if (value === '') return allowRoot;
  if (value.length > 240 || !alphabet.test(value) || /[\r\n]/.test(value)) return false;
  const parts = value.split('/');
  return parts.length <= 8 && parts.every((part) => segment.test(part));
}

function textBytes(text: string): number | undefined {
  if (text.length > 262144 || !text.isWellFormed() || text.includes('\0')) return undefined;
  const bytes = new TextEncoder().encode(text).length;
  return bytes <= 262144 ? bytes : undefined;
}
```

### Storage specimen and native operations

Three proposed tables, all package-owned. No SQL-to-object-store distributed commit. Exact UTF-8 database encoding checked at native proof; `text` preserves line endings and valid Unicode with no NUL. Collation `C` on paths gives exact case-sensitive ordering. No historical body in receipt. Names/schema are proposals, not migration files.

```sql
CREATE TABLE workspaces (
  id uuid PRIMARY KEY,
  custodian_id uuid NOT NULL,
  scope_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  closed_at timestamptz,
  revision integer NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 2049),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '7 days')
);
CREATE INDEX workspaces_custodian_expiry ON workspaces(custodian_id, expires_at, id);
CREATE TABLE workspace_entries (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  path text COLLATE "C" NOT NULL CHECK (length(path) BETWEEN 1 AND 240),
  parent_path text COLLATE "C" NOT NULL CHECK (length(parent_path) <= 240),
  kind text NOT NULL CHECK (kind IN ('file','directory')),
  stamp integer NOT NULL CHECK (stamp BETWEEN 1 AND 2049),
  body text,
  PRIMARY KEY (workspace_id, path),
  CHECK ((kind = 'file' AND body IS NOT NULL AND octet_length(body) <= 262144)
    OR (kind = 'directory' AND body IS NULL))
);
CREATE INDEX workspace_entries_children ON workspace_entries(workspace_id, parent_path, path);
CREATE TABLE workspace_mutations (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint)=32),
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 2049),
  PRIMARY KEY(workspace_id, operation_id),
  UNIQUE(workspace_id, revision)
);
```

Directory parent validity, exact path/derived parent, total size/count and ordinary/cleanup limits enforced by the owner operations under root lock, not via a second generic hierarchy engine. No other package writes these tables. SQL constraints are defense in depth; finalize table shape, registry/permissions and native proof before packets. Avoid count/body aggregation unbounded by cap; with at most 512 entries, ordinary scoped aggregate is sufficient at initial scale (no cached counters). No sensitive bodies in list/readback receipts. If measured large TOAST scans become material, introduce a stored byte length rather than external storage by reflex.

- Creation: validate scope and fixed absolute deadline; per-custodian transaction advisory lock, `pg_advisory_xact_lock(hashtextextended('workspace:create:' || custodianId::text,0))` (hash collision only serializes unrelated creation; namespace convention must be checked against existing advisory-lock consumers). Under lock, exact existing root with matching immutable scope/expiry is create replay, mismatched private root concealed, same authorized root differing expiry conflicts. If absent and deadline passed refuse; count open and retained roots, then insert under PK. Concurrent same ID from another custodian cannot create two roots; map unique collision safely after rollback/readback. No reusing IDs or changing original deadline after purge; caller's admitted identity/lifetime immutable. Consumer must not manufacture a fresh expiry for a retry. The hard physical purge horizon means no perpetual idempotency promise. Real create admission cannot use arbitrary client-supplied scope.
- For every existing-root operation: caller checks fresh external authority/fence when applicable, then scoped `SELECT ... WHERE id=$id AND custodian_id=$custodian AND scope_id=$scope FOR UPDATE` (native transaction; even reads initially serialize to simplify coherent snapshots). Check actual database clock after acquiring lock, not a time captured before waiting. Short statements, no LLM, I/O or long rendering inside tx. Read/write cutoff is authorization/operation decision under locked authoritative state, not an impossible guarantee to retract already returned bytes. For delayed disclose, provider/send and publication, consumer separately rechecks actual applicable permission/cutoff. Denied/foreign/missing never leak content or metadata. Lock order external owner anchors, custodian lock (create/cleanup only), workspace root. Never acquire custodian lock while holding root; cleanup only takes custodian lock then bounded root locks and does not acquire external owner locks. FND verifies real ordering and narrow role privileges, no finance lock for unrelated file CRUD.
- Mutation: validate and hash fixed versioned canonical tuple (workspace ID, operation kind, path, expected stamp or null, exact body bytes with length framing; discard has no path/body). Private receipt identity is `(workspaceId,operationId)`, not a model argument. Under root lock, check authorized exact receipt BEFORE current CAS or lifecycle state, while receipt retention still valid. Matching receipt returns original committed revision, not current file content; mismatch refuses. On no receipt, require open/unexpired, operation preconditions, quota; write exactly one entry or discard all, increment root revision, insert receipt in same transaction. Create-only null cannot overwrite; update/delete require exact stamp; directory nonempty refusal; directory removal and child creation serialize. Same-byte replacement may increment once as a new explicit effect; replay never increments. Root revision ceiling reserves one last discard at 2049; normal writes at most 2048. Deterministic refusals have no mutation/receipt; trusted caller must not reuse identity for different intent. Stable IDs for successful effects and ambiguous effects are indispensable.
- If the native commit fails ambiguously (connection loss/timeouts/cancellation around commit), report unknown and reconcile with the same input/operation ID under the same current authority and root lock. A receipt proves committed effect; no receipt after acquiring the lock while active permits identical retry; no receipt after expiry means no new effect permitted, absence only authoritative within retained root and after lock; purged/denied/ambiguous read is not proof of failure. No blind new operation ID; no repeat model generation just to recover the effect. Private readback metadata must not become an unauthorized disclosure channel. No effect assertion before outer SQL acknowledgement. Native failure injection needed.
- `list` validates directory and cursor; select immediate children by exact `parent_path`, order `path COLLATE C`, limit+1. Cursor binds directory, root revision and last path, rejects stale revision; not a grant. `read` exact path, optional expected stamp, copy bounded body. `readSelected`: 1..8 distinct exact path/stamp pairs, under same lock read all, reject entire selection if any missing/stale or aggregate exceeds 1 MiB; return copied exact current bodies, no retained immutable snapshot by Workspace. Consumer persists selected exact bytes or immutable prepared references before treating selection as sealed; later writes cannot alter that separately owned proposal. No automatic promotion or snapshot/history engine here.
- Discard: only explicitly admitted trusted lifecycle operation, no model tool by default; close and delete bounded working entries in one tx, retain metadata/receipts until replay horizon. It does not resolve a foreign pending publication. Cleanup: owner/admin admitted custodian only; under custodian lock take <=4 roots with database time past expiry+24h, lock each and recheck predicate, cascade delete. Expired root is not reopened, ordinary operations refuse; cleanup can lag without exposing content. Lifecycle owner triggers bounded cleanup as needed; physical deletion deadline (if legally/product required), backups and operations are separate, not silently promised. If the consumer must keep work beyond 7 days, hold affected integration and change lifetime design rather than extending a deadline on retry.

## Consumer composition and counterpart offers

| Counterpart | Offer at this exact baseline (not accepted) | Needed before |
| --- | --- | --- |
| LIB-D01 | Separate bound read/list operations against exact pinned view and current source-specific grant. Workspace has no Library import, no write route to pinned source. Selected output = copied path/stamp/text (or later immutable owner ref); Library owns content preparation, stable document/revision identity and atomic pointer updates. | Real combined read/output handoff; generic WSP may independently proceed after proof. |
| STO-D01 | One durable Workspace per admitted mission (caller derives UUID/scope/expiry and exact current execution fence); separate tools for scratch/draft CRUD and pinned reference reads. Consumer owns `scratch` vs selectable candidate classification, domain document mapping/removal proposals, seal and exact immutable proposal custody; scratch never selectable, no automatic path-to-canon. Use `readSelected` to capture exact bytes, persist immutable proposal before release/discard. Mission may continue editing only before its proposal seal; once selected/persisted, later edits cannot change proposal. Player never receives private Workspace merely because owns campaign. | Agree lifetime, candidate classification/selection, seal persistence and revoke/disclose cutoff before real consumer. |
| CAM-D01/DOM-D01 | Campaign decides/adopts only explicitly sealed selected proposal; Library+scene atomic admission external to Workspace. Reject/unknown publication leaves no implied new canon and may not trigger premature discard. A deleted working file is not a historical tombstone. | Domain admission, not generic workspace source. |
| FND-D01 | Native SQL transaction with current resource/Run/Activity authorization fence before WSP root lock; stable operation identity from trusted tool effect, exact input replay/readback. Check actual DB roles/registry, deadline/retention and cleanup trigger, fault injection. Existing `LocalOperation` observe applied only after commit ack, known-no-effect only with proof, unresolved otherwise; no provider, funding or worker activation. Map string effect keys to stable UUID only by trusted caller with durable association, never model path or tool-call text alone. | Native component proof and real consumer integration, distinct gates. |

Independent consumer A: human document analyst opens a private task scope, creates `notes/`, writes `notes/research.md`, reads stamp, replaces with CAS, copies selected bytes into a report and discards. No Library or Agents installed. Consumer B: creative mission scope with `scratch/research.md` and `drafts/outline.md` (both ordinary files to Workspace); separate authorized pinned Library reads; Storyteller selects exact eligible drafts, prepares sealed immutable proposal and Campaign admits or refuses. No names or product policy in generic contracts. Same storage and CRUD; different application authorization and meaning. If future coding task needs actual checkout or shell, introduce maintained isolated filesystem/sandbox composition independently; current logical text rows do not pretend POSIX support. If large artifacts become material, replace physical body representation only with proven custody/cleanup; path/scope/CAS and effect guarantees remain.

## Proposed construction footprint (not commissioned)

```text
packages/platform/workspace/        + new candidate, no source now
  README.md                          + boundary, usage, limits
  package.json / tsconfig.json       + ordinary workspace metadata
  src/index.ts                       + curated server API
  src/schemas.ts                     + strict inputs/results
  src/workspace.ts                   + scope/creation/lifecycle/read/select
  src/mutations.ts                   + exact CAS/receipt/transactional effects
  src/db/tables.ts                   + owned three relations
  test/paths.test.ts                 + lexical/text/refusal tests
  test/workspace.integration.ts      + real PostgreSQL isolation/recovery
  test/consumers.test.ts             + bounded two-consumer fixtures
  (additional focused native tests only when justified)
```

Estimate ~11–15 new files for independent E1, existing Drizzle/Zod/DB edges (no framework or provider package), registry and reviewed generated migration artifacts in `tools/db-migrations`/existing migration stream, lockfile/workspace tooling only as actually needed; source paths and size not yet frozen. Migration schema grants, canonical docs/package inventory and shared file changes by central owner after ratification. No runtime app routes, UI, Worker, model/tool imports, configuration/deployment, new services or finance mutations in component E1; real adapters in their owning consumer's later commissioned slice. No deletions/moves of existing files. Current handoff changes only this design and independent session entry.

## Proof and author challenge

| Gate / scenario | Discriminating evidence required | State |
| --- | --- | --- |
| Path/text | Reject traversal, encoded separators, empty segments, hidden names, NUL, malformed Unicode; exact bytes/limits | Standalone TS specimen 36/36 PASS; strict schema integration NOT RUN |
| Isolation and read-only | Two principals/custodians/mission scopes, guessed IDs, same path, foreign aggregate/list/receipt, read-only adapter no write-through; direct authz/execute-fence rejection | Native component and real consumer proof NOT RUN |
| Directory/quota | Duplicate create, absent parent, stale CAS, concurrent mkdir/remove/write, directory collision, 512 entries/8MiB/operation cap; simultaneous create across sessions vs custodian limit | Native PostgreSQL 2 connections NOT RUN |
| Exact effect | Two writers on same stamp -> one winner; delete/recreate ABA refused; same operation+same input replay one change; same ID different input conflict; concurrent retry after lost commit, later overwrite does not alter receipt | Native PostgreSQL/kill and restart proof NOT RUN |
| Selection | Exact stamps captured together; stale selection all refused; copied selected artifact remains unchanged after edits; scratch refusal is consumer policy; independently authorized pinned source cannot be mutated | Generic and cross-owner fixtures NOT RUN |
| Expiry/cleanup | Wait across expiry while waiting for lock; no renewed old create, receipt replay horizon, discard even at write cap, purge bounded and scoped, race cleanup with readback, no deletion of other owner's bytes, refuse unknown after purge | Native/fault proof NOT RUN |
| Authority/revocation | Fresh resource permission and stale execution fence denied; external writer lock ordering and role proof; delayed disclosure rechecked; no raw private content in logs/workflow payloads | Real consumer AUTHZ/FND gates HELD |
| Durability | Commit/rollback/reconnect and process replacement with real PG, no external provider; DB migration/role checks and schema registry | Native proof NOT RUN; no PostgreSQL/checkout in this investigation runtime |

Author defense: ordinary SQL state replaces neither native filesystem nor generic agent framework; this is a file-shaped bounded application capability. A root lock is a deliberate small-scale serialization point, not a global lock. Receipts and limits are needed for actual cross-process retry, not a universal effect engine. Read-only external references do not require mounts. No separate content history for mutable drafts; caller owns sealed output; deleting draft cannot rewrite immutable knowledge. Cost of this simplicity: no binary/exec/POSIX semantics, finite lifetime and bounded idempotency, ASCII paths, small aggregate reads, potential root contention. Large files, concurrent collaborators and executable checkout are later requirement-driven evolutions, not E1 defects. Explicitly hold real Storyteller integration until its permission/fence, publication and retention contract converge. Do not freeze or commission this draft: native failure/role and cleanup semantics still require confirmation, and independent design defense must judge exact candidate. The next measurable milestone is counterpart convergence on lifetime, exact output and authority/effect seam plus provider-free native specimen (authorized disposable environment only) and freeze candidate; no blind ratification. No source or production activation from this handoff.
