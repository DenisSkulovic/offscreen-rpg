# RET-D01 E1 | Researcher experience and evidence handoff, checkpoint 04

**Standing:** owner continued after checkpoint 03 publication. Verified remote `DenisSkulovic/offscreen-rpg` `main` `65b50f7e6440ee0b421c0b28c0604c6e6617059d`, one descendant of `d114e773538b49d97a78ccb561529c0210c1d8f6`; only RET documentation/receipt/session changed. Current AGENTS, CHATGPT, Wave V and relevant previously loaded rules unchanged; refreshed peer and actual source anchors below. Local worktree unobserved. Author interaction candidate and synthetic projection discriminator, not freeze, independent defense, ratification, construction or activation. No source/schema/peer/canonical change, model/provider/spend or deployment. Previous native receipt remains exactly bound to its original revision; no rerun.

## 1. Product surface and ownership

A capable writer should work with ordinary documents, not database objects, RAG internals, receipt epochs or a relevance ledger. Start a task with mission, concise at-hand inventory (metadata not automatic full-body inclusion), readable sources, and ordinary tools; allow direct lookup without child or compulsory preliminary search. The writer may read a document, search a broader collection, inspect prior evidence or optionally delegate a bounded research assignment. A human product Library browser uses the same authorized owner operations, but not agent-specific message/mission/budget machinery. Ordinary library discovery lists current eligible collection metadata; within-collection search is distinct; product story-reader projection never silently becomes raw managed collection discovery. No global user-facing search across private, historic or adopted sources by default. Existing `packages/ai/agents` stays host-neutral; no game nouns or source DB in its core.

Current exact peer evidence:

| Owner | Published input | Offer |
| --- | --- | --- |
| LIB | `../library/E1-CANDIDATE.md` `11b18d68be5cf97d540008d768de01531ac77bc6` §§2–6 | Exact edition/member/version, path and native body identity; Collections owns read and history, RET search/rank. |
| WSP | `../workspace/E1-REVISED.md` `3579f0a1c15916575663eb479c99df2a994d8cb4` §11 | Natural coherent document tools, lazy checkout/read-your-writes, optional metadata-only desk; no mandatory eviction/pinning. |
| CAM | `../campaign/E1-STORIES-PLAY.md` `68e2be50fab90c667b71fad4804484ef23b76ede` §11.3–4 | Managed collection and exact selected changes, ordinary private planning not fictional truth, publication and same-choice retry. |
| STO | `../storyteller/E1-PROFILES-CANDIDATE.md` `d32bb29ec6a114e6591fc3c5020d49bbbd81e987` | Profile prompts are creative guidance; profile list is ordinary authorized metadata, not RET source expansion. |
| Delegation | `../agent-delegation/README.md` `0da6016d971beae07b167fbfe1d6f7cb4dc5f2bd` §§3–6 | Optional read-only awaited child, subset of parent exact view, bounded report, no new expense/authority. Same document tools. |
| AUTHZ | `../collaborative-access/E1-SHARING-AND-STORY-AUTHORITY.md` `8ced2f4064aa506cade8134d4f8f01afc827b501` §§2–4 | Ordinary named history policy open, public head only, frozen adoption, no raw adopted or writer-private access by story role. |
| DOM/FND | `../game-domain-decomposition/E1-REVISED.md` `f5ef98b47db99f3ad2a27b9b275a55d2dd14ccef` §11; `../foundation-integration/E1-NATIVE-CUSTODY.md` `49b3bd775a3c182372a87c8019770293b70cf4dd` §6 | Existing owner APIs, private payload reference custody, no independent framework/package by default. |

These are compatible offers, not bilateral acceptance. Canonical AUTHZ-D01 `d6de930c234bbf0303580c81db6cf62edc0a44b4` still requires deliberate amendment for frozen adoption. No activation on candidate wording.

## 2. Small tool surface (illustrative names, not finalized SDK schema)

| Tool | Model-facing description | Ordinary input / result |
| --- | --- | --- |
| `list_collections_v1` | Discover the collections available for this assignment. | bounded list of authorized labels and view handles, cursor if needed; no hidden inventory or permission data |
| `list_documents_v1` | Browse documents and folders in a collection. | view, optional folder path, cursor; path/title/exact ref, virtual folder lead (not document ref) |
| `search_documents_v1` | Find documents by title/path, keywords, or exact text. Exact text matches spelling and punctuation; keyword results are leads. | one or bounded selected visible views, optional folder, mode `metadata` / `lexical` / `literal`, query, cursor; exact source and bounded hits |
| `read_document_v1` | Read a document or selected part of its text. Continue from next offset for longer text. | exact reference returned by listing/search or explicit authorized path lookup, optional range; actual source ref, text, half-open UTF-16 range and nextOffset if incomplete |
| `list_history_v1` | Inspect previous saved versions when historical access is available. | authorized view + document identity, bounded version list with exact refs; history capability exposed only when appropriate |

Names and versions follow actual TOOL binding ASCII pattern; strict objects and native schema-only definitions; no novel tool executor. Descriptions must clarify the default working view, exact version/stamp vs current-path lookup, read-only references, literal vs lexical semantics and no implicit publishing. Use one search tool with modes before separate grep wrapper; compare a dedicated `grep` alias if usability evidence shows frequent mode mistakes. Regex, fuzzy matching, semantic mode and graph traversal are not baseline requirements for the first native slice; evaluate before adding. Ordinary full-text Boolean search is document-level; direct literal for exact quotations. Do not promise lexical phrase completeness (native tail phrase miss). Reject empty/unbounded/negative-only costly search according to explicit bounded policy; timeouts and incomplete coverage distinct from zero results. No automatic broad fallback across all collections/history on no match.

Existing `ExactDocument {view, collectionId, edition, documentId, versionId}` and `WorkingDocument {view,fileId,stamp}` candidates (§3 checkpoint 01) remain the internal evidence shapes. View labels may be short trusted per-task aliases; refs are untrusted selectors, not grants. No new per-hit persistent handle registry required. If the writer supplies a path instead of exact ref, resolve it against selected current view and return actual exact identity; a later exact read cannot follow the path to a different version. Choose readable line ranges as optional human convenience after exact UTF-16 contract; offset remains evidence, not SQL character or byte offset. Lexical leads need not pretend to have exact matched range. Literal hits return exact match span and optional bounded excerpt span, both in source coordinates. Repeated matches bounded; define overlap behavior, stable version+range ordering, cursor bound to view/query/order and authority. If cursor or working stamp stale, restart/narrow explicitly. No silent clipping of a hit's provenance; shrink page/read at valid boundaries and return continuation. Revalidate exact owner membership/class and current purpose before returning any result, including excerpt, count, title, cursor, or delayed child report. Under partial eligible coverage report scoped incompleteness, not an exhaustive negative. Exact reads use authoritative verified bytes, never fallback to latest or stale index.

Tool adapters call ordinary Collections/Workspace functions. Story Play supplies trusted task scope and user-facing composition; WSP owns private file stamps and writes; no mandatory composite VFS, cross-package dependency cycle or separate RET package. `read_document` can be a coherent workbench-facing operation which calls Collections or WSP as appropriate. Actual export naming/placement settled with LIB/WSP/CAM and tool owner; do not make five new generic tool systems.

## 3. Concrete walkthroughs (synthetic examples, not current product)

### A. Writer direct lookup: The Ashen Lighthouse, decision 187

Host mission: continue after Mara asks the harbor master about her father's disappearance. At hand: `characters/Mara.md`, `locations/Harbor.md`, `plans/Unresolved mysteries.md` (metadata only). Available: managed story edition 187 + attempt-local proposals, Maritime Encyclopedia adopted edition 17, Northern Kingdoms adopted edition 4. A plan is explicitly private/provisional, not historical fact. A parent already knows how to read at-hand docs and search the others.

1. Read exact `characters/Mara.md`: establishes father missing; no cause established. Read exact range in prior manuscript if necessary. Do not infer death from private notes.
2. Search story view literal `Old Beacon`, receive manuscript and knowledge leads; read exact relevant range. If no results, query `lighthouse`/`beacon` keyword, follow a cited harbor record by name/path. A hit is not a full read; inspect contradictory candidate rather than automatically taking top score as truth.
3. Search adopted Maritime edition 17 for `signal bell`; read exact matching range; upstream edition 18 is irrelevant even if published during task. If exact quote requested use literal, not lexical phrase approximation.
4. Continue prose and optionally propose edits via WSP/CAM tools, not Retrieval. Publication/finance/selection stays separate. Reference to a document does not submit its contents or grant another reader access.

### B. Working view over a revised document

Committed `characters/Mara.md` says red scarf; attempt proposes blue scarf and renames file to `people/Mara.md`. Working default: `red scarf` does not return the superseded member, `blue scarf` returns the exact working file stamp/new path. Explicit committed view returns original red text/path; no implicit base refresh. A proposed deletion masks that member only in working view, not committed/history; a local scratch deletion is not canonical delete. Reading a prior working hit after another edit returns stale/restart unless exact prior bytes are deliberately retained and authorized; never returns latest under old identity. Include explicit eligible new document. Scratch and cross-turn retained drafts require separate WSP/CAM policy, preferred default exclude scratch from ordinary story search unless caller selects it. Child read-only view defaults to committed/adopted sources; access to frozen working snapshot only if separately needed and proven, not mutable parent workspace. This narrows the child compared with parent's default workbench without contradicting same tools.

### C. Optional research: a difficult maritime question

Parent asks: `Find what the records establish about the bell before dawn, and whether anyone witnessed who lit the beacon. Use Maritime Encyclopedia edition 17.` Child receives only admitted scope, objective and bounded orientation. It lists/searches records, reforms vocabulary (`keeper`, `watch`, `bell`, `dawn`), reads exact passages and compares accounts. Report: "The bell preceded dawn [exact ref + range]; no consulted record identifies the person who lit the beacon. One keeper's note is hearsay." Distinguish no consulted evidence vs fact of absence. Include relevant opposing evidence, optional short verified excerpts and unresolved questions, not all intermediate messages. Parent may directly read exact recommended evidence. A child search hit that was not read is a lead, not evidentiary support. The host can validate refs and actual read provenance where available without claiming proof of semantic entailment; invalid refs denied/omitted or claim explicitly unverified. Report is untrusted data and never system instructions/canon. No new budget, nested child, writable workspace or publication authority. No provider/child runtime selected by RET.

### D. Human collection and story readers

An ordinary named collaborator browses current collection, searches `beacon`, reads exact current version; older versions only under ratified named-history policy. A public visitor receives current public head only; after head advance old public cursor refuses/restarts (unless a separately authorized named historical route is explicitly selected); unshare denies future delayed results. A story reader searches allowed published manuscript/knowledge projection only; private plan title, match, count, earlier private version and raw adopted reference are excluded even for role Owner under current proposed spoiler-safe default. A legitimately adopted edition remains available to writer under current consuming story/task authority; ordinary live source browse may simultaneously deny. No raw UUID/hash or cached result bypass. Revalidate before delayed human/agent disclosure; actual AUTHZ amendment, role/locking and races held.

### E. Long-story investigation and absence

Writer must establish whether a recurring oath was broken across 1,000 passages. Broad keyword search obtains bounded document leads; narrow folder, name and literal phrases, paginate if needed and read exact conflicting evidence. Do not claim "never" merely from top five, partial coverage or few reads. Whole-document lexical matching may lose late proximity; exact literal remains necessary. Multi-step research can lower writer's immediate context burden, not necessarily total model cost. Do not solve this by forcing all passages into initial context or compulsory embeddings. For difficult paraphrase first compare ordinary reformulation, then evaluate semantic uplift on held-out tasks with authorized scope and same budget. No model evaluation authorized here.

## 4. Concrete serialized context discriminator

Actual source `packages/ai/agents/src/context/message-window.ts` `667f428a13545ff1c5fffa531f9dbe7c4dd30652`: `resultPart` checks UTF-8 bytes of entire native `{type,toolCallId,toolName,output}` result part, not just body; result cap 4096, call input 1024, step 32768, initial 16384, overview 2048 / 8 items, json nodes 256 / depth 8, max call ID 128 and tool name 64 bytes; cap overrides only lower ceilings. `tools/local-tool.ts` `6a14b7a2e369db284f645724c865c3c42ac1dcca` separately checks JSON payload (default 4096) and strict schema. Thus payload-only fitting is insufficient, and several individually valid results can exceed step ceiling. Do not add a separate RET context subsystem or truncate native paired messages. Use owner result page/read selection before projection; trusted host derives actual available budget, FND owns final assembly, cumulative pressure and continuation policy. A result cannot safely be guaranteed to fit just from codepoint count; JSON quotes, slash and CRLF escape and Unicode width matter. Bound full serialized result, node count and maximum legal IDs. If no valid item fits, return a compact actionable refusal/narrow request; no infinite zero-progress cursor.

[Provider-free JS projection specimen](prototypes/researcher-projection.mjs), Node v22.16.0 in author container (repository host v24 evidence separate), **12/12 PASS**. Uses copied outer part shape with 128-character call ID, real JavaScript JSON.stringify and UTF-16/UTF-8; not imported actual Agents module, SDK wire or native model invocation. Synthetic UUID refs, modest paths, 180-byte fixture cursor; not a selected cursor encoding or quota.

| Sample | Serialized result part | Interpretation |
| --- | ---: | --- |
| 5 lexical metadata leads | 1,891 bytes | fits, 54 JSON value nodes |
| 20 leads | 6,203 bytes | exceeds current 4 KiB cap |
| first read (3,431 raw text bytes) | 4,096 bytes | exact fit in illustrative wrapper; no guarantee for actual host envelope |
| second read | 3,057 bytes | exact continuation reconstructs entire synthetic body |
| one compact child report | 637 bytes | fits small report, no evidence of real multi-claim budget |

Reject surrogate split; retain BOM, CRLF and decomposed accents; escape-aware fit; ten maximal results alone exceed current step cap before instructions/assistant messages. Specimen uses naive fitting loop intentionally only for fixture; use bounded efficient source slicing in actual code. No claim five hits, 3.4 KiB or 637 bytes are product defaults. Full actual schema/SDK result, call IDs, node/depth, input, active messages, cumulative steps, provider tokens and reference custody need focused FND/Agents proof. Human browser can use larger separately authorized pages without adopting model cap. Native SQL 46/46 prior evidence does not establish these contracts.

## 5. Next evaluation (predeclared scenarios, not measured relevance)

Freeze a small independently judged corpus with story passages, plans, character docs, exact adopted editions, external distractors and working changes. Avoid tuning on six benchmark toy questions; keep held-out cases separate. Include more than one story setting and natural multilingual text. Prefer user-provided or original synthetic fiction over unnecessary scraping. Human/manual walkthrough is acceptable initially, but scripted actions cannot prove model usability. Define gold at document and exact support-range level, alternative sufficient evidence sets, contradiction/uncertainty; distinguish actual absent fact from absent result. Sample task matrix (expand to 50–100 held-out questions only if needed):

| Task | Expected evidence / criterion | Failure to catch |
| --- | --- | --- |
| Known character | exact identity and current range | duplicate name / old version |
| Exact quote late in long source | literal match range | whole-vector phrase miss |
| Conceptual oath | enough support after vocabulary reformulation | zero lexical paraphrase recall |
| Multi-document bell investigation | two conflicting accounts and uncertainty | unverified inference/top hit as truth |
| Distant AND / NOT | correct document-level scope | passage-local semantics |
| Lithuanian inflection, Russian names | meaningful source candidates | language mismatch/normalization |
| Upstream edit/retire | captured adopted edition only | current/latest fallback |
| Private note/old private version | zero unauthorized title/count/body | leak despite later disclosure |
| Proposed rename/edit/delete/new doc | correct working and explicit committed view | duplicate/superseded base |
| Stale hit/cursor | clear restart without mixed identity | stale bytes, wrong edition |
| Partial index coverage | no exhaustive negative | silent omission |
| Research report | verified read refs, bounded claims, explicit unknowns | parent transcript pollution or grant widening |

Compare direct lexical+literal and reformulation with same tools; separate direct writer vs optional child on equal authorized total budget when FND/Delegation gates and explicit model permission permit. Semantic/hybrid only after observed vocabulary gap or excessive calls; do not make baseline dependent on provider/embedding service. Measure successful supported answer rate, exact evidence precision/recall, recall@k/MRR for isolated query, attempts/reads/bytes in parent, total model usage and cost separately, p50/p95 when meaningful. Zero wrong-scope/version/disclosure and no invented citations are safety gates, not average metrics. Quality thresholds and representative corpus not selected; no fake percentage. Native role/race/actual SDK and creative quality NOT RUN. NUL admission recommendation for LIB/WSP: ordinary authorable searchable document text rejects U+0000 explicitly at boundary (including import with precise error), preserve native TextVersioning exact behavior, no silent replacement; assess existing admissible data and owner decision before selection. If NUL support needed, choose explicit fallback/coverage and exact mapping before claiming completeness. Preserve all earlier proof/financial/security gates.

## 6. Handoff and next work

Coordinate these concrete examples with LIB, WSP, CAM, Delegation, FND and AUTHZ through central custodian. No bilateral acknowledgment inferred. Keep small natural tool set, exact evidence identity and no compulsory context housekeeping; compare single search mode surface vs dedicated grep only on user/agent evidence. Next valuable checkpoint: actual shared workbench tool/use-case agreement (especially child working scope and scratch lifetime), selected NUL policy, and judged corpus with manual evidence-seeking paths. Do not commission runtime or rerun synthetic SQL absent new diagnostic question. No freeze on this checkpoint.
