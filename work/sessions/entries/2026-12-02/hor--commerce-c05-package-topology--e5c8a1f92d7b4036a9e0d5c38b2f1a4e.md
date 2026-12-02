# HOR-C05 | Commerce package topology

**When:** 2026-12-02  
**Baseline:** `496a2976e8c39087129f42e66ee6e8a56d0b80c2`  
**Authority:** owner HOR direct-main exception  
**Scope:** mechanical topology for `packages/commerce/{usage-custody,usage-policy}`; no SQL, transaction or financial semantic changes.

## Integrated

- Usage custody `src/` grouped into `accounting/`, `authority/`, `execution/`, `settlement/`, `history/`, `persistence/`; root factories and `schema/` unchanged; 33 production modules preserved.
- Usage policy budget modules under `src/budget/`; four public export entrypoints unchanged.
- Tests: `test/unit/<area>/`, `test/fixtures/`, `test/integration/`; custody `test` + `test:integration` scripts aligned with foundation conventions.
- External compiled-path repairs: `tools/verification/suites/packages/inference/{fixture-db,qualify}.mjs`, `packages/ai/inference/test/contract-closure.test.mjs`.
- README: new `packages/commerce/README.md`; custody/policy package READMEs; custody transaction isolation wording corrected (read committed + in-tx session re-verify).

## Final trees (custody `src/`)

```text
accounting/  authority/  execution/  settlement/  history/  persistence/  schema/
contracts.ts  encoding.ts  index.ts  operator.ts  result.ts  runtime-factory.ts
```

## Verification

| Gate | Result |
| --- | --- |
| `@offscreen/usage-custody` build + typecheck | PASS |
| `@offscreen/usage-custody` unit suite | **337/337** PASS |
| `@offscreen/usage-policy` build + typecheck + test | **37/37** PASS |
| `test:integration` (2 files, prebuilt inference dist) | **3/3** PASS |
| `pnpm exec turbo run build --filter=@offscreen/inference...` (declared `test:integration` prerequisite) | **NOT RUN** (`@offscreen/temporal-runtime` build failure in workspace) |
| `tools/verification/suites/packages/inference/qualify.test.mjs` | **NOT RUN** |
| `git diff --check` | clean |

## Publication

Published SHA: `9d919a90c` on `origin/main` (HOR body `3fa45ddc5`, receipt follow-up included).