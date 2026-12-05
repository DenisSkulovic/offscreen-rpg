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
- `packages/ai/agents/src/turn/run-turn.ts` reassembles context with active assistant/tool groups after effects. The accepted [Agents contract](../../../../../docs/technical/platform/agent-core.md) prefers disposable fresh task context; native tool call pairing, exact continuation and effect custody preserved. No generic memory package implied.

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
