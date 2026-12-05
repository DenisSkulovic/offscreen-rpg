# DOM-D01 | Ownership map after the Wave V reorientation

**Standing:** central refresh, 2026-12-05, by the Wave V central owner (Claude Code), at `main` `d80361bca616a88450a8b5344b42cb0a55120f38`. It **replaces the allocation in [E1-DRAFT](E1-DRAFT.md)**: one cohesive Campaign, Storyteller as creative executor, generic Library. That draft remains historical evidence for its landscape, invariants and proof cases, which still apply. Decisions are recorded in the [central convergence](../../committee/domain-wave-v/portfolio-convergence.md). This map is a proposal for defense with the critical-path E1s. It is not a canonical package catalogue, and it creates no package.

## Owners

| Owner (candidate package) | Owns | Does not own |
| --- | --- | --- |
| **Stories** `domain/stories` | Story identity, title/synopsis/cover/tags, administrative lifecycle, accessible list and details, membership (owner / player / reader), immutable configuration revisions (profile pin, collection pins, mode `narrative-v1`), personal recency (early) | Progression, current head, decisions, writer, agents, spend |
| **Story Play** `domain/story-play` | Opening, offered decisions, admission and receipts, the writer (role/mission config, output contract, tool binding, sparse checkout, change-set sealing), the desk, publication (passage and notes as text refs in E1; the managed story collection later), history, recovery and Try again, the Workflow/Activity definitions for this workload | Profile CRUD, collection internals, file storage, accounts, payment policy, mechanics |
| **Storyteller** `domain/storyteller` | Persistent creative profiles: identity, immutable revisions over Text Versioning, presentation metadata, built-ins (custodial publish), copies, grants and public toggle, authorized exact resolution for use | Which profile a story uses, execution, prompts as host instructions, tools |
| **Content Packages** `domain/content-packages` (existing) | Validating authored world/rule/start packages | Persistence, story state, rule execution |
| **Document Collections** `platform/document-collections` | Collections, documents, editions, interval membership, version compare-and-set, grants and public toggle, managed mode with manager association, shared-transaction managed commit, exact range reads | Game meaning, story publication decisions, search ranking, working files |
| **Workspace** `platform/workspace` | Private durable text files: paths, edits, moves, bounded reads, exact selection, effect receipts with epochs, lifetime and cleanup | What enters context, desks, checkout correspondence, publication |
| **Retrieval** (RET-D01 decides placement) | Derived search indexes over exact immutable text, authorized query, ranking, source-range results | Source authority, access policy, research strategy |
| **Agents / Models** `ai/*` (existing) | Generic turn execution, context assembly, tools, provider calls | Domain meaning, spend authority |
| **Entitlements / Usage** `commerce/*` (existing) | Eligibility; reservation, dispatch, settlement | Domain admission |
| **AuthN / DB / Text Versioning / Object Storage** (existing) | Identity; native transactions; immutable text; bytes | Authorization of domain resources |

Shared sharing semantics are defined by [AUTHZ-D02](../collaborative-access/README.md) and enforced separately by Stories, Storyteller and Document Collections. There is no shared ACL package.

## Dependency direction

```text
web/story-play ─┐   web/stories ─┐   web/storyteller ─┐       (future UI features; compose in apps/web routes)
                v                v                    v
domain/story-play ──> domain/stories ──> domain/storyteller
       │                    │
       │                    └──> platform/document-collections   (authorized pins, managed collection creation)
       ├──> platform/document-collections   (managed commit in shared tx, exact reads)
       ├──> platform/workspace              (desk + task files)
       ├──> retrieval                       (later)
       ├──> ai/agents, FND-approved generation seam (no raw Models)
       └──> commerce/usage + entitlements   (through FND's first-consumer seam)
platform/* and ai/* never import domain/*.  domain/stories never imports story-play.
apps/api, apps/worker: thin hosts; register routes, workflows and activities defined in packages.
```

Story Play's Workflow entry stays deterministic and free of SQL and network code. Activities run on Node and bind ports. The former SQL-free rule on `@offscreen/storyteller` is retired with that package's executor role (central C5).

## Transactions and lock order

Each owner writes only its own tables. Cross-owner atomicity uses owner-exported SQL-only functions that run inside one native Drizzle transaction opened by the coordinating owner (Story Play for gameplay, Stories for management).

**Global lock order.** Every writer follows this order, and no lock is upgraded backwards:

1. Finance anchors (Usage / ENT), only on paths that need them. **Never acquired while holding any domain lock.**
2. Story root
3. Story member / configuration rows
4. Storyteller profile roots, in UUID order
5. Collection roots, in UUID order (managed story collection + attached references)
6. Story Play operation / publication rows
7. Workspace roots, in UUID order

Collection and profile writers that run independently of a story (owner edits, grant changes) lock only their own root. They never take a story lock.

**Atomic units:**

| Unit | Committed together |
| --- | --- |
| Story creation from a prompt | Story root (with profile pin), owner+player member, admitted opening operation + attempt 1 |
| Admission | Operation row consuming the current offered decision, captured configuration and pins |
| Publication | Publication row (passage and notes text refs prepared outside SQL, offered options), attempt and operation `published`, story `last_published_at`. Later: plus the managed collection edition |
| Try again (owner O2) | New attempt on the same slot, only when the latest attempt is `failed` with a retryable code (written after expense settled); stores the consented maximum |
| Attempt fence | `running → unknown` under the story lock before any recovery reads Usage (in its own transaction). T0 and T2 call Story Play's liveness check through a port injected into Usage, reading the attempt row `FOR SHARE` (CAM §5) |

Generation, object preparation, provider calls and Temporal starts always happen **outside** SQL transactions.

## Responsibilities not yet owned (backlog, activation conditions)

| Future responsibility | Likely owner when launched |
| --- | --- |
| World state (entities, possessions, attributes) | New package, designed when the first mechanic needs authoritative state |
| RPG mechanics (rules, dice, outcomes) | Pure package with no dependency on Stories or Story Play; Story Play integrates its outcomes |
| Time and activities | Progression owner, possibly together with world state at first |
| Co-op and advanced participation | Stories (membership, invitations) + Story Play (interaction policies) |
| Forking | Story Play (lineage, checkpoint) + Stories (new resource) |
| Product Library, Product Experience | Web feature packages; a domain package only if real product logic appears |

These are recorded in the [design backlog](../../backlog/README.md#wave-v-product-evolution-candidates). DOM-D01 owns proposing their boundaries when they launch.
