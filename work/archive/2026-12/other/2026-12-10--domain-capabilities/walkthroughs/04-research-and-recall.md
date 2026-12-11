# 04 | Large-document research, isolated subagents and actual context

**Standing:** candidate comparison, not ratified. [Standing](README.md). Storyteller encounters a blue light; exact adopted Maritime Folklore includes a hypothetical 50,000-line text. A second collection “100 Techniques for Better Writing” is also available. Size is illustrative: if selected text-versioning or read limits cannot represent this as one doc, evaluate bounded ranges/chunked document organization; never silently truncate or set arbitrary total story length. No assumption that current implementation supports it.

## Ordinary direct exploration

```text
list_documents(collection="maritime-folklore", folder="")
 -> titles, bounded list, next page (no full bodies)
search_documents(collection="maritime-folklore", query="blue light", mode="literal")
 -> legends.md @ exact version, line 354, bounded snippet + exact range
read_document(collection="maritime-folklore", document="legends.md",
              startLine=300, endLine=400)
 -> exact bounded excerpt, version/range identity, continuation if needed
```

Line numbers illustrative (settle inclusive/exclusive contract, CRLF/Unicode and conversion to stable UTF-16 spans in RET). Search can navigate names, folders, content, lexical and exact text; no default vector pipeline. Index derived, scoped before results/counts/ranking, not authority. Working view vs committed historical view explicit. Reads may add convenience references to working environment; only actual included excerpt enters this model request. Do not equate opening an editor tab or availability with full context injection. Tool result cap and exact serialized wire cap independent of file size.

## Optional delegated research

```text
Parent assignment: Investigate whether the maritime blue-light motif
could connect to the warehouse incident; distinguish sources that disagree.
Sources: exact adopted Maritime Folklore; relevant story historical scope
only if separately bound. Necessary orientation: current clue, no full parent
transcript. Child tools: same scoped list/search/read, no publish/write/spend.
Child report: Two legends link the light to warning; one to safe passage.
Evidence: legends.md @ version X, lines 340–380; rituals.md @ version Y,
lines 60–80. Uncertainty: traditions conflict; not branch fact.
```

The writer can investigate a large collection of writing techniques similarly and receive a concise report + 2–3 recommended documents. If useful it explicitly reads selected ranges itself; these become available references and actual excerpts. Do not inject all child reads/full transcript or automatically pin every recommendation. Parent retains interpretation and narrative submission; child results are untrusted proposals. No mandatory child, recursion, parallel fan-out, writable child, or role handoff. Compare small direct lookup vs larger independent research. Child allocation carved from same admitted envelope, exact scope/remaining budget/deadline, cancellation, settlement/readback and private durable payloads preserve existing financial/fencing rules. No fresh allowance or provider activation. Actual delegation runtime not claimed.

## What coding-agent evidence supports

Public primary descriptions inspected 2026-12-05: [Cursor dynamic context discovery](https://cursor.com/blog/dynamic-context-discovery) describes moving oversized tool output to files for on-demand reads; [Cursor harness](https://cursor.com/blog/continually-improving-agent-harness) describes base context and dynamic additions; [Cursor tool calling](https://prod.cursor.com/learn/tool-calling) describes adding tool results to context and resending context; [Claude Code operation](https://code.claude.com/docs/en/how-claude-code-works) describes tool-backed operation and large-output pressure. These support on-demand discovery and context management, not proof of Cursor's exact proprietary file-range deduplication/replacement or current UI-to-wire mapping. Treat user's “opened file sections separate from history” as hypothesis and design inspiration, not observed implementation fact. Compare conventional bounded read results, compact tool receipts and on-demand discovery first.

## Actual Offscreen baseline at f04193108f76d096f6729c56cf2e8ac7e7ea0d6e

- `packages/ai/agents/src/context/assemble-model-context.ts` (`8d00ea4481b56d55cde6a7eadf89475afdeabae8`) builds native instructions and messages with a JSON user wrapper (mission, input, environment, approvedProcedures, previousTurnsOmitted), complete optional history and active messages; no separate mutable document-excerpt projection.
- `packages/ai/agents/src/context/message-window.ts` (`667f428a13545ff1c5fffa531f9dbe7c4dd30652`) validates paired native messages, bounds each result and total serialization, selects whole completed-turn suffix; active tail is retained, no automatic deduplication of read content. Fixture caps lower-only, e.g. resultBytes 4096; realistic consumer ceiling required via FND, not silent truncation.
- `packages/ai/agents/src/turn/run-turn.ts` reassembles context with active assistant/tool groups after effects. The accepted [Agents contract](../../../../../../docs/technical/platform/agent-core.md) prefers disposable fresh task context; native tool call pairing, exact continuation and effect custody preserved. No generic memory package implied.

## Physical execution trace | retrieval over committed and working views

See [legend](README.md#physical-execution-trace--document-package-pass-2026-12-05). RET owns discovery mechanism, not authorization or canonical source. The physical retrieval package is still unselected. Functions `searchView`, `searchCommitted`, `searchWorking`, `resolveHit` below are G names for a concrete interface offer, not compiled exports. Compare retrieval inside Collections vs a separate platform capability; no second persistent search service or mandatory vector backend selected.

| Caller -> function                                                                                     | Input -> result / ownership                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Story Play bound `search_documents` -> Workbench? `searchView`                                         | model aliases/query -> actual admitted exact source views, current overlay and scratch policy; no raw IDs granted by prompt                                                                                                       |
| Workbench? -> RET `searchCommitted` -> Collections `listSourceMembers` / exact scoped member selection | authorized C@1 or F@17, mode literal/lexical, permitted membership/class -> derived hits; RET checkpoint 03 candidate: Collections-owned whole-document lexical GIN / trigram literal projection, no hidden docs affecting output |
| Workbench? -> RET `searchWorking` -> WSP `list` / `read`                                               | eligible W paths and stamps, bounded exact working text -> hits; direct scan hypothesis for bounded changed files, not reindex on every edit                                                                                      |
| Workbench? / RET merge                                                                                 | exclude superseded base identities/paths from current working view **before** ranking/page/count, merge relevant exact working hits by selected semantics; source scope labels and coverage explicit                              |
| Writer `read_document` -> Workbench? `resolveHit` -> Collections `readSourceRange` or WSP `read`       | exact source/version/range or root/path/stamp; stale working hit refuses, not automatically latest; response bounded by actual model serialization cap                                                                            |
| Story Play binding -> native `@offscreen/agents` `invokeTool` continuation                             | concise authorized tool result, existing active native assistant/tool message pairing; no full source or child transcript preload                                                                                                 |

Example 03: C@1/D42/V1 contains `Steve trusts Bob.`. Working W/path/stamp 7 contains `Steve is increasingly suspicious of Bob.`. Searching working story view for `trusts Bob` must not return V1 as current; explicitly committed C@1 or authorized historical query can find V1. Searching `suspicious` in working story view finds stamp 7. If renamed, old base path masked and new path hit has actual stamp. If removed, no current hit; original exact committed view unchanged. Scratch matching text not included in default eligible view unless explicit selected policy; never reader exposure. Adopted F@17 stays separate and immutable even if source owner edits/unshares/retires under intended frozen acquisition policy (binding AUTHZ amendment still required). Filter by authorized members, audience and exact view before observable hits/counts/snippets/ordering. Post-filtering a top-K result is not equivalent to correct authorized retrieval; compare ordinary SQL prefilter/exclusion and separate grouped working results, with honest `partial` coverage if necessary. No anonymous merged rank or implicit reindexing all story history.

Illustrative exact range arithmetic (UTF-16 half-open): `Steve trusts Bob.` has 17 code units; `trusts` is [6,12). Working `Steve is increasingly suspicious of Bob.` has 40 code units; `suspicious` is [22,32). Candidate result `{path:'characters/steve.md',view:'story-working',matchRange:{start:22,end:32},excerpt:'suspicious',handle:'h7'}`. Host resolves `h7` to exact scoped W/path/stamp 7; no authority by knowing handle. A later write/rename invalidates this exact working read and caller may re-search; historical committed evidence has exact immutable version. RET's proposed `fileId` needs reconciliation with WSP root/path/stamp before freeze. Line numbers are UI/model convenience; return exact range and continuation; test CRLF/BOM/emoji and no surrogate split. Byte caps measured on serialized result, not only raw excerpt. Exact read may use TextVersioning.read on full body internally, but model receives only bounded requested slice; no claim of native partial object read.

### Current RET checkpoint alignment

RET checkpoint 03 proposes exact immutable native revision identity for a derived `document_search_body` within Collections; metadata-only revisions reuse it. Candidate synchronous projection insertion in owning publication transaction from already prepared bytes, no external calls; known failure rolls back edition and preserves seal. Compare actual lock/batch cost and owner-selected degradation policy vs asynchronous scoped incomplete coverage before adoption. Literal means exact substring (escape SQL wildcard syntax), lexical leads need not claim exact span or exhaustive phrases; authoritative range localization separately. Native specimen receipt 46/46 is previous RET evidence only, not integrated workbench proof. Checkpoint 04 retains root working identity mismatch and compares one search tool with literal/lexical modes vs separate grep; no feature removal adopted here. Synthetic serialized result 12/12 is RET evidence, not actual Agents assembly. Confirm child access to immutable committed/adopted views; frozen working snapshot only if separately needed and proven, not mutable parent state. Existing AUTHZ/FND cutoff and child budget still apply.

### Capacity findings to resolve with actual owners

TextVersioning actual `MAX_TEXT_BYTES = 524288` and WSP candidate file max 512 KiB. 50,000 lines at 40 ASCII bytes + LF average = 2,050,000 bytes (~1.96 MiB), does not fit one current revision. Even 10 bytes + LF per line exceeds max. Do not silently truncate or impose mandatory chapters as product semantics. LIB/FND compare raising native bound (including object/delta/reconstruction/in-flight constraints), author-organized chapters where natural, and transparent logical chunking if needed (adds identity/range/version complexity). Also reconcile NUL: native text revision accepts NUL; PostgreSQL text and WSP candidate reject it. RET proposes explicit ordinary-document ingress rejection for owner review; if that changes intended support, preserve existing direction until owner decides. Alternatively exact literal fallback or reversible derived mapping with explicit incomplete coverage, no byte rewriting. RET tests logical ranges across chosen representation; WSP tests whole working-copy limit if such docs editable. Large-read result must additionally respect Agents fixture `resultBytes=4096` (serialized tool part) and active-turn total cap; WSP 64 KiB range ceiling is not model allowance. Prefer explicit continuation and realistic measured caps; no silent downgrade or separate persistent context cache. User approval required before adopting changes that narrow or otherwise simplify existing design intent.

Delegated researcher receives same authorized exact read-only source views, not Workbench edit bindings. Child `search/read` -> RET/LIB as above, child report is separate bounded result to parent, not parent read/availability signal. Parent can explicitly open/read recommended exact range through normal binding. Child lifecycle/budget/custody in existing Delegation/FND investigation; no special search service or automatic model transcript transfer.

RET/WSP/DOM to settle direction of actual imports: if Workbench calls RET for working-view search, RET must not import Workbench; pass trusted bounded source inputs/ordinary functions as appropriate, not a universal source adapter framework. Alternatively RET implementation inside Collections for committed text and consumer-owned working composition; compare actual query code and dependency graph. A non-game editor reproduces overlay semantics, not story authority. No implementation or new package selected.

## Working retrieval composition continuation

[07 §5](07-document-workbench.md#5-retrieval-do-not-confuse-a-composed-view-with-an-index) identifies the needed pre-ranking committed exclusion predicate, explicit working stamp/target overlay, comparable lexical semantics (bounded native scorer versus separately declared groups), and cursor invalidation even for correspondence-only removals. Do not equate naive JS scanning with PostgreSQL lexical ranking, merge unrelated top-K scores, or introduce a persistent draft index by assumption. RET checkpoint 03/04 remains an offer; no placement or simplification adopted.

## Compare actual model request representations

Case: same exact `legends.md` range read five times, then overlapping range, then different version of an editable story doc. Distinguish identical content, new version, overlap, failed read, exact historical read and current working read.

**A: conventional native tool history.** Each successful read returns actual excerpt in matching native tool result. On subsequent steps the active tail includes previous full results, unless a separately approved projection changes that. Repeated reads may duplicate bytes. Avoid redundant reads, bound ranges, compact search/edits; no history rewriting.

```text
Request 1: initial orientation + tools
Request 2: initial + read(300–400) call/result [vX excerpt]
Request 3: initial + read(300–400) call/result [vX excerpt]
                   + read(300–400) call/result [vX excerpt]
```

**B: candidate managed document-excerpt projection.** Track exact scoped document/version/range (or working stamp) in a bounded projection separate from the durable observation record. Present read results as compact references only if actual request still makes needed excerpt available; compare first-read and repeated-read messages preserving valid call/result pairing. A subsequent read can refer to an already presented range, but never claim the model currently sees bytes that were omitted. Historical read remains historical, not silently replaced by latest. An edit changes working identity; old result was true at time of read. Separate immutable effect record from derived context representation; do not rebind effect receipts, secretly rewrite what happened, lose evidence needed for durable replay, expose data outside current scope, or break native provider continuation/caching. Possible approach: explicit projected excerpts with reference-only tool results from the start, not retroactive mutation; exact wire proof required. Compare overlap coalescing for identical version only and removal/reload behavior. No generic context cache or state machine selected.

```text
Candidate request: base + bounded exact excerpt projection [vX 300–400]
                   + paired read-call/result refs, repeated observations
```

Evaluate A/B with actual serialized native messages (including tool schemas, IDs, JSON escaping, repeated/overlapping range, read/edit/read, different versions, child report, reload/replay and scoped disclosure); byte/token footprint, cache effects vs full cost, model usability, error behavior and recovery. Hypothetical 100 lines x 12 tokens/line x 5 identical reads = 6,000 excerpt tokens vs 1,200 once; excludes refs, metadata, caching, other context and total child cost. Not benchmark or billing forecast. Larger context not necessarily better attention. Provider-free trace proves representation, not creative quality. Future authorized real evaluation only after applicable gates.

RET owns exact discovery/range contract; WSP/consumer owns availability and working identity; FND coordinates CTX/AGT/TOOL actual context seam. Delegation owner evaluates isolated research, not a new special search backend. Do not require new design/package before this comparison reveals concrete need; no compaction/conversation launch by assumption.
