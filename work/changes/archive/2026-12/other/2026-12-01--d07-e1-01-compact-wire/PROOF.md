# D07-E1-01 | offline proof and source-join gate

Planning-time status: all checks NOT RUN; actual results are recorded at the end of this file. Use compiled production decoder and existing node:test. Root cwd, installed pinned workspace dependencies/build tools; no live resources, paid/provider calls, network installs or shared environment. Test fixture bytes in memory. Commands (on later explicit commission):

```bash
pnpm exec turbo run build --filter=@offscreen/story-interface...
node --test packages/story-interface/dist/test/narrative-wire.test.js
pnpm repo:module-graph
```

Require build success, all new test cases PASS, existing module graph no introduced hard error (required gate must pass; inherited failure report and stop affected join for planner disposition), and exact new public export/no dependency change. No full test suite or native qualification assigned to this Change.

| Case | Expected discriminating result |
| --- | --- |
| Compact object, nested array/object, canonical primitive | ok, deep equal decoded value; no domain acceptance claim |
| Full 24,000 code-unit ASCII/BMP/astral and control/NUL strings (native compact JSON bytes) | ok at 192 KiB, exact decoded strings, no trim/replacement |
| Each supported cap with valid literal quoted ASCII string of exact cap, and one byte over | exact cap ok; +1 size; actual byte count not UTF-16 length |
| UTF-8 BOM, malformed byte sequence, empty/truncated/mismatched brackets or unterminated escape | framing |
| 16 nested arrays (root depth 1) vs 17 | 16 ok; 17 framing |
| Array of 9,999 scalar nodes vs 10,000 (root counts too) | 10,000 total ok; 10,001 framing even below punctuation limit |
| Array of 9,999 empty objects vs 10,000 (root counts; punctuation 19,999 vs 20,001) | first ok, second framing; exercise preparse bound |
| Punctuation/escaped quotes/brackets in string | compact value ok, scanner ignores structure inside strings |
| Identical duplicate keys, escaped-name duplicates, nested duplicates | framing; cannot accept last-key-wins |
| Whitespace/trailing newline, alternate escape, `-0`, `1e309`, noncanonical numeric and integer-key ordering | framing (literal noncompact inputs); compact native form ok |
| Canonical escaped lone surrogate | framing guard accepts exact compact spelling; domain scalar validator later refuses, no claim of domain success |
| Unsupported cap via deliberate runtime cast | framing; no caller-size control |

Exact negative cap tests can build independent quote+ASCII literal with cap-2 characters; +1 use cap-1. Huge fixtures bounded <200 KiB and no repeated stress campaign. Node TextDecoder is actual standard implementation here, not browser/native host evidence. Final test counts reported from run, not promised 22/22.

Downstream: D04 actual DTO and maximum combined legal input/read structure, typed response/status/correlation, real body/receiver/Next/proxy/auth/owner/settlement, browser read and full M1 proof remain [assigned](../../../../../../docs/technical/platform/verification-programmes.md#narrative-application-edge-e1-d07d09). No fixture or source test certifies these. Parent records actual SHA, diff, tests and remaining owner, archives packet and joins only designated implementation target after own gate; no main merge or enablement. Stop on required failure or unsafe/unknown scope.

## Recorded results (2026-12-02)

Source candidate `5a290ed73cb9b1e012677b60b47d387220d9811d` on `change/d07-e1-01-compact-wire`, base `f098b1fb49617128dfd1e66524b2287397e1aaa3`; diff is exactly the three permitted paths.

| Check | Result |
| --- | --- |
| `pnpm exec turbo run build --filter=@offscreen/story-interface...` | PASS |
| `node --test packages/story-interface/dist/test/narrative-wire.test.js` | PASS, 16/16 |
| `pnpm repo:module-graph` (global) | **FAIL — inherited**: one hard error `forbidden-authority-writer-import` at `packages/story-engine/src/campaign/action-executions.ts:44` (`../storyteller/writer-continuation`), plus inherited `authority-writer-debt` and `unresolved-relative` warnings |
| Differential non-regression | PASS: module-graph output (counts, hard-error set, warnings) identical between a clean checkout of base `f098b1fb4` and the candidate; no new hard error, no SQL-free closure violation, no graph exception |

Planner disposition (2026-12-02, existing planner-disposition clause above and isolated Design-branch verification policy): isolated source join permitted on this bounded differential basis. Global graph clearance remains mandatory before D07/D09 main integration and activation. The inherited correction belongs to the story-engine authority-boundary owner, outside this Change. Existing formatting (`packages/story-interface/package.json` already failed Prettier before this edit) and unresolved-relative warnings are inherited and not repaired here. Host, DTO-extrema and native proof remain NOT RUN.
