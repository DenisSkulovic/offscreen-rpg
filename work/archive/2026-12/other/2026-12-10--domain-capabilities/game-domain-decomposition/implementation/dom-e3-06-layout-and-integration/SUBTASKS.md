# DOM-E3-06 | Task queue

Base SHA `0822bd20fe1022a635a397c7f6e84bd9a0838d1f`; actual branch/HEAD must be refreshed. State: draft; selected task: none. Shared path custody and cross-Change dependencies: [group register](../EPIC.md). Cards use current paths; final structural integration is 06. No child staging/commit, no unassigned tests or independent architecture research. Contract anchors: [source map](SOURCE-MAP.md), [proof](VERIFICATION.md).

| Task | Result                                                         | Source prerequisites (not a blanket Change wait)                                                            |
| ---- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| T01  | Split table declarations without SQL change                    | none; one writer DB tables; author isolated from semantic files                                             |
| T02  | Group untouched player reads, progress, inspection and schemas | none for untouched paths; archive moved by T05                                                              |
| T03  | Move command modules and content lock                          | 01 current command source stable (T01–T04); 03/05 can continue unrelated source                             |
| T04  | Move writing, workspace, content and native execution          | 02/03/04 relevant source stable; T03 owns content lock and admission digest first; publication moves by T05 |
| T05  | Move publication and current archive to their clear homes      | 05 source stable; no full 03/04 qualification wait for move authorship, exact interfaces verified           |
| T06  | Atomic import/export and host reconciliation                   | T01–T05 move postconditions plus 00–05 source closure; one custodian owns all common write paths            |
| T07  | Rewrite living docs and qualify the coherent target            | T06 coherent source and source gate; parent/acceptance owner executes proof                                 |

## T01 | Split table declarations without SQL change | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none; one writer DB tables; author isolated from semantic files. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/db/tables.ts (retire after imports migrated), src/db/tables/{gameplay,workspace,execution-records,content,inspection,columns,index}.ts. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 file map §2 Tables; src/db/tables.ts:all 16 table declarations; tools/db-migrations/src/registry/story-play.ts (read only); unit/tables.test.ts (read only).

**Algorithm:** Move exact declarations/enum constants and column helpers into specified six owner modules; mutual admission/publication FK stay in gameplay, workspace/execution direct imports, content and inspection as mapped, explicit index exports identical. No schema/name/column/default/index/check/FK/constraint/grant/SQL changes. Keep deliberate no FK for audit story and workingFile currentRevisionSeq. Do not edit consumers or manifest yet; T06 mechanical integration. On isolated branch may have unresolved old import until coherent assembly; do not invent compatibility barrel.

**Test:** source gate only; G-I schema/history/registry identity.

**Negative:** All 16 exact symbols once, no migration diff, same deliberate absent FK and generated columns.

**Stop:** Circular inference/Drizzle output changes semantics; stop, no migration generation; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T02 | Group untouched player reads, progress, inspection and schemas | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** none for untouched paths; archive moved by T05. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/progress/{dev-stream,preview-publisher}.ts, src/inspection/{audit,config,designation,events,manifest,providers}.ts and exact mapped new destinations, src/writing/preview.ts (ordinary reads/progress bodies stay where they are; shared indexes belong to T06). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 map §2 physical rows for reads/progress/inspection; inspection/manifest.ts; inspection/providers.ts; progress/preview-publisher.ts; schemas/inspection.ts (read only).

**Algorithm:** Move diagnostic stream/preview to inspection/live, extract existing PreviewPublisher/PreviewTarget port types to writing/preview; keep ordinary player stream/hints/phase in progress, inspection manifest/workbench/attempt queries/event cursor and audit per map. Keep optional injection and no reverse writer->inspection dependency. Ordinary reads stay owner, no query optimization. Leave shared public index/export reconciliation to T06 (avoid modifying shared index.ts; if internal progress/inspection barrel changes needed, T06 owns final). Only mechanical imports within owned moved files; cross-owner target imports use map, no new private export.

**Test:** source gate only; G-R/G-I.

**Negative:** No inspector absent production role, audited access and no private data leak; browser DTOs unchanged.

**Stop:** Diagnostic owner or host boundary would require new authority/API; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T03 | Move command modules and content lock | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** 01 current command source stable (T01–T04); 03/05 can continue unrelated source. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/admission/{admit,command,decision,head,launch,opening-start,opening,quote,refusals,retry,status,intent}.ts (retire after moves; shared admission/index.ts belongs to T06), src/execution/quote-token.ts, src/commands/** (only mapped new modules), src/content/locks.ts, src/writing/composition-digest.ts (admission digest only; coordinate T04 existing digest move). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 map §2 mixed admission launch/decision/admit/command/head; actual 01 output; execution/quote-token.ts; content/content.ts:scopeKey; E3 §7 names.

**Algorithm:** Implement exact mapped splits by existing symbol: command runner acceptStoryCommand/createFundedAdmission, eligibility lockStoryAndCheckReadAccess, records typed insert/funded attempt, receipts exact replay, transaction funded/prepared, funding, consent readUnverifiedQuoteTerms/currentTerms, quote, action/status files. Extract content lock shared and exclusive expression same bytes/order; co-locate admissionCompositionDigest with existing compositionDigest, T04 owns moving existing body into same destination sequentially after T03. No old command path or compatibility barrel; T06 owns public commands/execution indexes. Preserve all behavior.

**Test:** source gate only; G-A/G-I.

**Negative:** No duplicate command path or signed token/digest change; prepared launch no finance.

**Stop:** A symbol has competing owner or lock bytes changed; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T04 | Move writing, workspace, content and native execution | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** 02/03/04 relevant source stable; T03 owns content lock and admission digest first; publication moves by T05. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/activities/{generate-step,index,types}.ts, src/attempts/{attempts,bind,close,fence,tools}.ts, src/effects/**, src/steps/**, src/working/**, src/writer/{compose,context,file-reads,file-writes,grep,policy,research-tools,run,search-overlay,submit-tool}.ts, src/drafts/**, src/content/{content,policy}.ts, src/execution/{composition-digest,start,synthetic-funding,usage-binding,writer-policy}.ts, src/reconcile/**, src/workflows/**; corresponding mapped destination files only (exclude publication/preview/content locks and shared indexes owned by T02/T03/T05/T06). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 map §2 physical/mixed allocations for activities, writer, filesystem, content and reconcile; 02/03/04 outputs; native workflow/activities paths; writer/compose.ts:composeWriter/composeWriterMission.

**Algorithm:** Use complete map, no alternative layout. Split actual Activity factory/runtime/execution-state, keep private writer cache in create-activities; writing steps/attempts/tool-effects/tools/retrieval, workspace native filesystem/read-files/edit-files/file-errors/drafts, content read/write/erase/errors, native start/recovery/queries and existing Workflow/Activity registration. Move actual helper bodies once, direct ordinary imports. Merge existing compositionDigest into T03 destination in serial custody, no duplicate. Keep H01/H02 signal/marker/settlement, one edit transaction and tracker state. No new folders or generic cache/service. Keep actual native workflow index and names, no static server imports. For mixed cross-owner symbols use mapped destination; T06 owns final external and shared imports.

**Test:** source gate only; G-E/G-W/G-M/G-I.

**Negative:** No native closure violation, content authority or lock order change; no dead duplicated source.

**Stop:** Actual mixed file cannot be split without new dependency/authority or circular runtime import; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T05 | Move publication and current archive to their clear homes | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** 05 source stable; no full 03/04 qualification wait for move authorship, exact interfaces verified. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/attempts/publish.ts, src/writer/{seal,proposal}.ts, src/publication/{prepare,commit,prepared-opening,submit-preflight}.ts, src/prepared/verify.ts, src/at-hand/convert.ts, src/archive/read.ts; mapped publication and reads/archive.ts destinations only. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 map §2 publication/archive rows and §5 publication; 05 output; writer/seal.ts:sealProposal; attempts/publish.ts:publishAttempt; archive/read.ts current three functions.

**Algorithm:** Move actual submit-proposal and proposal schema into publication, preflight alongside it, publish-attempt with guard, commit/prepare/prepared-opening/verify-prepared/writer-references. Move current archive read to reads/archive.ts with only current functions. Preserve actual exact edition path/set, selected metadata, cancellation, receipt and finance-first transaction order. No new export, no path aliases or stale wrapper. Leave package index and public wiring to T06.

**Test:** source gate only; G-P/G-R/G-I.

**Negative:** No new seal bypass, exact historical version and sealed evidence preserved.

**Stop:** Unexpected live caller or new cross-owner write needed; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T06 | Atomic import/export and host reconciliation | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T01–T05 move postconditions plus 00–05 source closure; one custodian owns all common write paths. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** src/index.ts, src/admission/index.ts (delete), src/commands/index.ts, src/execution/index.ts, src/activities/index.ts, src/reads/index.ts, src/progress/index.ts, src/inspection/index.ts, src/db/tables/index.ts (only final export reconciliation after T01), src/worker.ts (delete), package.json, all moved source/test files for mechanical import-only updates; repository-relative exact host files in E3 source map §4, tools/db-migrations/src/registry/story-play.ts only if required by identical exports, .dependency-cruiser.cjs and existing affected path-specific rule fixtures; test/unit/{tables,workflow-imports,reads-schemas-closure}.test.ts, test/integration/writer-joint.integration.ts export assertions. Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** E3 map §4 Public imports; source map §4 Current host import reconciliation; Play package.json/index.ts/admission/index.ts/worker.ts; actual API/Worker host files named there; unit/tables.test.ts:351+ and writer-joint.integration.ts:865+.

**Algorithm:** Single custodian rewrites every relative import in moved source and all 73 maintained test/support paths using exact old->new symbol map, no semantic change. Public paths exactly root,/commands,/execution,/activities,/workflows,/db,/reads,/schemas,/progress,/inspection. Use current explicit symbol disposition in map; migrate actual host old /admission and /worker by named mapping, keep root deployment and /schemas and native Worker import.meta.resolve workflow. Move diagnostic exports to /inspection, player ones /progress. Update old export list assertions and compose closure negative, preserve role/graph checks. Re-run tracked exact import census, no retired subpath or deep imports; no lockfile/migration change. No generic compatibility exports. Use compiler to catch mechanical import mismatches; material new caller/architecture stops.

**Test:** G-I source build, schema, graph and scoped unit commands (parent, not children).

**Negative:** No old subpaths, unauthorized write export, schema/server or Workflow import, dependency cycle or grant change.

**Stop:** An unknown maintained host caller needs changed contract, schema diff or graph relaxation; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.

## T07 | Rewrite living docs and qualify the coherent target | DRAFT (design and plan gate)

DEPTH=PATCH

**Requires:** T06 coherent source and source gate; parent/acceptance owner executes proof. Common release: focused defense and owner ratification, independent plan review, commission and verified branch/receipt. Authoring may be parallel on the exact disjoint write set after those gates.

**May write:** README.md; repository-relative living E3/HOR owner and actual affected current README/technical links only under custodian; group proof receipts (no historical edits). Paths relative to `packages/domain/story-play/` unless repository-relative explicitly. **Must not write:** all other owners' files, shared migrations, manifests, branch/catalog or fixtures outside assigned scope; mechanical corrections at final integration owner only.

**Read:** Play README; E3 map §2 representative navigation and §4; HOR UNDERTAKING/OVERVIEW current sections; group PROOF.md; actual resulting files.

**Algorithm:** Rewrite current README for real happy path launch/decision->writing->workspace->submit/publish->reads, prepared no-attempt branch, recovery and inspection entry; remove stale inactive/no-route statements and old paths. Reconcile owning current docs/rules/undertaking without append-only override; preserve inherited activation gates. Run joint proof on exact assembled candidate, report actual footprint and navigability, prior test baseline vs current; do not mark Ready/Done on incomplete evidence. Final built-result independent review before final acceptance; owner authority for main checkpoint separately as required.

**Test:** G-I and joint acceptance lead, no paid/live proof.

**Negative:** Meaningful legacy tests retained, actual current code understandable, no false qualification.

**Stop:** Critical/High test/architecture mismatch, missing required native proof or permission; keep affected Change open; any unexpected security/financial/transaction or material contract mismatch returns to planner.

**Receipt:** exact edited paths and source SHA, delta and verified prerequisite, real assigned test result or NOT RUN, remaining proof owner, precise mismatch if stopped. Parent owns commits and joins.
