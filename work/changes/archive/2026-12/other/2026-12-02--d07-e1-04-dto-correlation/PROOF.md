# D07-E1-04 | assigned offline proof

Planning-time status: repository checks NOT RUN; actual results are recorded at the end of this file. Root cwd, installed pinned workspace dependencies. Use existing node:test/assert and actual compiled production helpers plus canonical public D04 parser. No network installs, live services, native infrastructure, provider or browser runtime. All test inputs independent literals, not generated from the implementation under test. Choose distinct canonical UUIDv4 with letters so changed identity is genuinely different. Use actual route grammar from 02 to capture representative routes, but literal status/code and shape expectations. Source-only planner syntax transpile is not proof of implementation.

```bash
pnpm exec turbo run build --filter=@offscreen/story-interface...
node --test packages/story-interface/dist/test/narrative-dto.test.js
pnpm repo:module-graph
```

| Vector | Required observable |
| --- | --- |
| Opening and decision with exact path and legal DTO | `parseNarrativeCommand` returns detached valid command; command kind, key, campaign preserved; full escaped/multibyte scalar-valid prompt survives (include 24,000 UTF-16 code units within cap); no normalization |
| Crossed key (both PUT), crossed campaign (decision), swapped kind, extra owner/hash, GET with body | null; no command candidate; D04 malformed field and invalid scalar remain refused |
| Recorded preparing/admitted/running opening, admitted/running decision | projected status 202, parse accepts 202 only; actual independent literal receipt; 200 refuses |
| Held/uncertain/rejected/published PUT receipts (use legal reason and result fields) | projected 200, parse accepts 200 only; 202 refuses, terminal rejection is receipt not domain error |
| Crossed receipt key/kind/campaign, wrong decision result sequence (captured base+1), wrong opening result sequence, missing or crossed original captured command | null; no success and no fake held/uncertain |
| GET operation all legal receipt states incl preparing, matching exact key | status 200 only; no command allowed; wrong key or 202 null; known metadata/prior checked downstream |
| Current playable or associated pending opening, scene and metadata literals | exact campaign, status 200; crossed campaign, wrong status, private/extra fields refuse |
| Historical scene exact requested sequence | matching campaign/sequence + literal false accepted; crossed campaign/sequence, canChoose=true refuse |
| History default20 / explicit small limit, empty with before=1, legitimate short final page | accepted when correlated; wrong campaign, count above limit, any item >= before, non-null next on short page, mismatched next or invalid metadata chain refuse |
| Collection valid empty / explicit page limit, full page with valid next, cursor ties by key, earlier timestamp | accepted; count above limit, non-null next on short page, equal or newer tuple (including same timestamp larger key), duplicate opening key with different dates, crossed/malformed next, private fields refuse |
| Every domain code: exact pairs and route families | invalid-command 400 and not-found 404; PUT-only four 409 and admission-unknown 503; GET-only observation-unavailable 503; wrong status or family refuse; server projection and client parse agree with literal expectations |
| Refusal shape and host separation | extra fields, array/null, getter/nonenumerable `code`, unknown code, web_owner_changed 409, web_unavailable 503, status 2xx with refusal / error with success all refuse; no raw private exception text |
| Actual 01 compact wire plus 02 route and 04 correlation | decode a literal compact opening/response, then parse; noncompact frame refuses at 01; valid compact crossed DTO refuses at 04. No new parser or fake authority. |

Use D04 literals consistent with actual `parseReceipt`, `parseCurrent`, `parseHistory`, `parseHistoricalScene`, `parseCollection`; independent tests may adapt the already-inspected portable D04 test literals (not import test source from another branch). Prove default page limit with actual legal 21-item page, using literal construction and genuine descending dates/keys/metadata rather than relying on invalid DTOs. For duplicate collection keys choose distinct timestamps so the underlying D04 ordering itself would pass; for wrong limit/short continuation construct D04-valid page first and assert actual D04 parser accepts it before route check, similarly for crossed valid receipt/scene/collection cases. This distinguishes correlation from shape refusal. For PUT wrong sequence use a legal published decision sequence that differs from captured base+1. At least one real guard check with actual compiled 01; no browser, database or invocation claim.

Gate: build and all focused tests PASS, exact three source/test paths, manifest parsed delta solely the new export, existing 01/02/03 source and five D04 canonical blobs unchanged, no lockfile/dependency changes. Global module graph inherited sole hard error `forbidden-authority-writer-import` at story-engine `action-executions.ts:44` is already documented by 01/02/03; permit this isolated intermediate join only if hard-error set and warnings contain no new or affected violations relative to archived 02 target, no SQL-free closure violation or graph exception. Report global FAIL truthfully and differential PASS only if verified; source-edge count may change because of legitimate imports (describe exact difference). Do not rerun accepted D04 portability/01/02/03 suites when their source unchanged; actual legal combined DTO extrema, native D04, browser/SSR and API header/status/owner/response writing/flight settlement remain downstream. Global graph clearance mandatory before main integration and activation. Unexpected affected failure stops. Archive exact results and join only D07 Design branch.

## Recorded results (2026-12-02)

Source candidate `01f98063eae2a4c85828567fc8290b92ffbaf4bb` on `change/d07-e1-04-dto-correlation`, target base `aa5d65fba71aed0c136ef91a69e5f1223f53f2da`; diff is exactly the three permitted paths, manifest delta solely `./narrative-dto`, no lockfile or dependency change, 01/02/03 sources and the five D04 blobs unchanged.

| Check | Result |
| --- | --- |
| `pnpm exec turbo run build --filter=@offscreen/story-interface...` | PASS (6/6) |
| `node --test packages/story-interface/dist/test/narrative-dto.test.js` | PASS, 12/12 |
| `pnpm repo:module-graph` (global) | **FAIL — inherited**: sole hard error `forbidden-authority-writer-import` at `packages/story-engine/src/campaign/action-executions.ts:44` |
| Differential non-regression | PASS: output identical to the archived 02 candidate run (same hard-error and warning sets, 1382 source edges, no new import edge counted); no SQL-free closure violation or graph exception |

Test construction note: two first-run failures were test-fixture errors, not source defects (a published opening receipt must carry sequence 1 under D04; a non-null history `nextBefore` needs a full page for the requested limit, so the before-bound vectors use an explicit limit). The decided source was not changed. Global graph clearance remains mandatory before D07/D09 main integration and activation. Readiness-deferred M1 (captured command custody), L1 (default limit 20 restated), L2 (build confirmed TypeScript narrowing) are recorded. Native, host, browser/SSR proof NOT RUN.
