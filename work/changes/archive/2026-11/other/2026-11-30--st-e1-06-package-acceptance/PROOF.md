# ST-E1-06 | assigned proof

**Current:** ST-A1–A9 PASS at assembled head `30d5b68ae13d27b5a14725465abf826697a2e3a3` (see receipt below). Historical: READY per [readiness 02](../../../../../designs/archive/storyteller-mission/implementation-record/committee/readiness-02.md). [Group proof matrix](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md).

**Assigned join gate:** Actual package source and compiled ST-A1–A9 final gate, acceptance lead as specified in group PROOF. No source-only main join.

**Positive source postcondition:** One narrow export and assembled package compatibility. Exact paths and symbols per TASKS and SOURCE-MAP; parent compares actual diff to intended local boundary and authored tests. No changes outside permitted source/test paths.

**Negative / behavioral obligations:** A1–A9 final compiled proof. Each task records discriminating cases; source-only receipts cannot claim compiled or behavior PASS. Actual compiled tests executed by acceptance lead in ST-E1-06 with exact commands in group proof, not repeatedly on each cheap child.

**Predecessors:** Change entry/T01: 01–05 exact modules/tests joined, no public export or index yet, receipts intact. T02: T01 complete in same worktree, exactly the selected new subpath/index now present, all old exports/deps/lock unchanged; no self-join.

**IR-H01–H03 correction:** [CONSTRUCTION](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §6 T01 and T02 separate entry predicates; compiled direct-wrapper identity and all six new/legacy suites per group PROOF §§3–4; test exact 06 Change head before join.

**Failure:** missing source/pin/receipt, unsafe drift or failed required check stops affected join; return exact evidence. No protected/native/paid operations; no publication, authority or custody verification implied. [Durable joint holds](../../../../../../packages/storyteller/NARRATIVE-INTEGRATION.md) remain ST-J1–J4 NOT RUN.

## Acceptance receipt | assembled compiled gate (2026-11-30)

Exact assembled source head `30d5b68ae13d27b5a14725465abf826697a2e3a3` (`change/st-e1-06-package-acceptance`, based on `implementation/storyteller-mission` `35e5346a0511`), clean worktree, Node v24.19.0, pnpm 11.19.0, TypeScript 5.9.3, `pnpm install --frozen-lockfile` only (no lockfile/dependency change). Commands from repository root, in order, each exit 0:

1. `pnpm exec turbo run build --filter=@offscreen/storyteller` — exit 0, 8/8 tasks.
2. `pnpm --filter @offscreen/storyteller typecheck` — exit 0.
3. `pnpm --filter @offscreen/storyteller test` — exit 0, 226 tests, 226 pass, 0 fail/cancelled/skipped (legacy and new). Per-suite (run separately): contracts 38, content 10, prepare 24, terminal 28, interpret 27, export 6 = 133 new, all pass.
4. `node work/designs/open/storyteller-mission/component-specimen.mjs` on Node 24.19.0 — PASS (fixture-only design specimen; not a substitute for package proof).

Pinned goldens asserted by the compiled tests: release `28f67886…cf22`; opening preparation `e95c3e77…a8d0` (3402 B), body `e0b05ff0…6948`; continuation preparation `56fdc7e5…9d4b` (3567 B), body `9b9a10ec…27c8`; stress 31916 B with four presented. None changed.

Compatibility: only `packages/storyteller/package.json` gains one `./narrative-v1` export (4 added lines); `pnpm-lock.yaml` and all 17 legacy exports, scripts and dependencies unchanged (asserted independently by `narrative-v1-export.test.ts`); compiled closure of `dist/src/narrative-v1` visits only local files plus `node:crypto`/`node:util`/`zod`. Census: no existing source imports `storyteller/narrative-v1`; 213 files reference `@offscreen/storyteller` through unchanged legacy subpaths.

Repairs made by the first compile (recorded, not golden changes): `observations.ts` shorthand typo `laterSources` (TS2552); two ST-E1-04 test expectations wrong against the spec (digit-only fixture UUID cannot test upper-case; the 32nd late alias `s33` is outside `s1..s32` so it is a shape fault, not the record-cap fault). One environmental prerequisite: the legacy `fork-lineage-evidence` test requires sibling `@offscreen/story-engine` built (`dist` absent in a fresh worktree; passes in the primary checkout); built it in the owned worktree with `turbo run build --filter=@offscreen/story-engine`.

Not proven at the original assembled gate: ST-J1–J4 (held); body 64 KiB cap unreachable through the public wrapper; no native, provider, deployment or paid operation; prettier/eslint not run on new files. Owner component acceptance still required; no main merge. The private 256 KiB commitment ceiling is no longer in this list; the correction below supersedes the earlier "unreachable" statement.

## Private commitment ceiling correction (2026-11-30)

Executable narrative-v1 source is unchanged from assembled head `1f81409ee1aef68db894e7513c674c90cb2582b4`. The prior package result remains 226/226 for that executable source and the tests that already existed; this correction does not rerun that package suite. The preparation suite gained the exact-boundary positive and the one-byte-over negative.

Commands from the corrective worktree, Node v24.19.0, pnpm 11.19.0, each exit 0:

1. `pnpm exec turbo run build --filter=@offscreen/storyteller` — exit 0, 8/8 tasks (storyteller `tsc` rebuilt; dependency builds cached).
2. `pnpm --filter @offscreen/storyteller exec node --test dist/test/narrative-v1-prepare.test.js` — exit 0, 25 tests, 25 pass, 0 fail/cancelled/skipped. The previous preparation file had 24 tests.

Measured on the new case: baseline private commitment 173042 bytes, exact private commitment 262144 bytes, visible pack 27947 bytes at both sizes. The overflow input adds one ASCII byte to unselected guidance that occurs once in the private tuple, so its canonical size is 262145 bytes; `prepareNarrative` refuses `limit-exceeded` and does not return a body.

Body 64 KiB ceiling: the guard stays. It is unreachable under current upstream bounds. The conservative calculated maximum is 27999 bytes. No public fixture was added for it.

Still not proven: ST-J1–J4; native, provider, deployment or paid operation. Owner component acceptance and main integration remain separate. Prior archived Change receipts are unchanged apart from this ST-E1-06 correction.
