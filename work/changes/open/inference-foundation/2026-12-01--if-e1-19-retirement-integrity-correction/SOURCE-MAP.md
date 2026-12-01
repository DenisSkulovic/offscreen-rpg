# IF-E1-19 | Actual source map

| Defect | Actual anchor at e92b180f0 | Selected correction |
| --- | --- | --- |
| Active removal always refuses, prior tombstones may vanish | `packages/commerce/usage-custody/src/scope-policies.ts:134–215` | exact active→retired transition, preservation, permanent no reuse, forbid invented marker |
| `definitionStableKey` includes ID, so cannot detect alias | `scope-policies.ts:80–100,185–195` | separate semantic key without ID/version/limit; preserve stable accounting key |
| Existing tombstone rechecked on every publish | `history.ts:435–558,560–582` | check new tombstones + equivalent newly active IDs against retained markers only; never require global quiescence just to retain marker |
| Retirement check ignores verified historical classification | `history.ts::verifyRetirementQuiescence` | reuse IF18 exact generic/legacy settled validators, scope-specific expiry; global exposure probes from legacy-cutover.ts::verifyQuiescence plus window U/P |
| H05 canonical protection | `packages/usage-policy/CONTRACT.md` §29, `history.ts::verifyRetirementQuiescence` 435–558, `legacy-cutover.ts::verifyQuiescence` 430–489 | global lane quiescence for transitions and alias gate; no platform retire; retained markers alone do not freeze later revisions |
| M01 elapsed clock | `fixture-db.mjs::pollDbClockPast` 1135–1140, `packages/usage-policy/src/window-semantics.ts::containsDispatch` | absolute original dispatch + rolling duration, equality excludes, bounded DB poll; existing elapsed helper unchanged |
| Timestamp comes from submitted marker | `packages/usage-policy/src/budget-types.ts:50–110`, `scope-policies.ts::publishScopeSnapshot`, `operator.ts::readDbNow` | DB stamp newly retired marker; preserve prior exact timestamp; return exact new persisted tombstones through existing receipt |
| Temporary NOT RUN | `qualify.mjs::SEGMENT_BLOCKERS`, `sql-cases.mjs::compositeScopeAndRollback`, `fixture-db.mjs::snapshotOf/publish` | actual retirement scenario, no temporary marker; retain ordinary NOT RUN/time/cleanup semantics |

`usageBudgetScopeRevision.effectiveAt` already DB timestamp; no schema change. Snapshot limits 20 active/100 retired, no duplicate IDs, scope equality strict. Protected CLI already returns sanitized result (`tools/inference-custody/src/cli.ts::sanitizeOutput/dispatchCommand`); no new command. `authority.test.ts` already exercises scope parsing/hash; `history.test.ts` has fake bounded history owner; IF18 adds exact original facts. Local source/dirty state not observable; no runtime proof.
