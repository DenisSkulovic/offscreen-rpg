# HOR | Temporal Runtime foundation relocation

**When:** 2026-12-02  
**Baseline:** `c66f13696299a524e4c7f4887d500d8a86aecebf`  
**Authority:** owner HOR direct-main exception  
**Scope:** `packages/foundation/temporal-runtime` — physical relocation, test organization, host narration, path reconciliation only; semantics unchanged.

## Integrated

- Moved `packages/platform/temporal-runtime/` → `packages/foundation/temporal-runtime/`; `@offscreen/temporal-runtime` identity preserved.
- Tests: `test/unit/{client,host,probe,traces}.test.mjs`; `test/integration/client-native.test.mjs` (explicit script); `verification/{qualification,traces,probe-activity,execution-probe.workflow}.mjs`.
- Host phase narration on acquisition, Worker startup, termination, shutdown, unsafe-custody release.
- Reconciled `pnpm-lock.yaml`, `infra/verification/smoke/temporal/*`, Agent Core qualification imports, inference suites, `packages/README.md`, execution contract, open Change navigation paths.

## Verification

See publication receipt (`git diff --check` PASS; package build/test NOT RUN when workspace dependencies absent).

## Remaining

- Archive/evidence SHA-bound citations intentionally retain pre-relocation paths.
- Native re-qualification not commissioned; historical DE-E1-03 receipt unchanged.