# MONO-16 | Every package's declared surface is specified and tested; unexercised code is classified

**Type:** Improvement (requirements and verification conformance)
**State:** Planned
**Blocked:** no.
**Parent:** [Strict enforcement](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-18 (direct: the declared package interface belongs in the requirements, with tests)

## Outcome

The rules now say ([documentation](../../../.agents/rules/documentation.md#requirement-sets), [verification](../../../.agents/rules/verification.md#tests-are-specification)): a package's declared public surface is a requirement; a public-surface specification test proves it against the built export map; a designed but not yet exported name is a `(not built)` statement with a `todo` test; code no specification test exercises is a lead to classify. This issue brings every unit to that rule.

## Requirements

- Each package or app with an `exports` map, or with consumers, has a requirement set that states the names each entry exposes.
- Each such unit has a public-surface test through its built export map, asserting the exact runtime names, and a type-level check where shapes matter.
- Each designed-but-withheld name is a `(not built)` statement with a `todo` surface test.
- Each unit's unexercised code is listed and classified: missing test, missing statement, or removed.

## Findings on 2026-12-18 (measured; the statement count is by `**PREFIX-n**` bullets and is approximate)

- Without a requirement set: `packages/ai/models`, `packages/commerce/entitlements`, `packages/domain/content-packages`, `packages/domain/storyteller`, `packages/foundation/text-versioning`.
- Statements named by a test: 935 of 1,169 in the sets that use the bullet layout; 142 verified by inspection, analysis or demonstration; 47 `(not built)`; 81 with no verification (two observability units under `infra/platform/observability/` hold 42 of them).
- Public-surface tests: `packages/foundation/cache` (`test/public/exports.test.mjs` and `declarations.ts`) is the only complete example.
- Coverage: no unit publishes a coverage report. The 107 symbols un-exported by `99af52c2f` are in no requirement set except five limit constants, which now say so.

## Plan

1. A tooling issue adds a per-package coverage run (`node --test --experimental-test-coverage`, Vitest coverage for the web packages) as a script, with no threshold.
2. Providers before consumers (foundation, platform, ai, commerce, domain, web, apps, tools), one unit per change, with the [component requirements skill](../../../.agents/skills/component-requirements/SKILL.md): write the surface and statements, then the surface test, then conform the export map. The five missing sets are written first and need the owner's decisions where intent is unclear.
3. For each unit, run coverage, list unexercised code, classify it with the owner's requirement, and remove what no requirement needs.
4. Retire the 81 unverified statements (add the test or the verification method).

## Verification record

Not started.
