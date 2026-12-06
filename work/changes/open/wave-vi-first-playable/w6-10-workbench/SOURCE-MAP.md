# W6-10 | Source map

Verified 2026-12-06 on `main` `9ec1a05f4` and `implementation/domain-wave-v` `26a3e2d2f`.

`packages/domain/story-play` does not exist on either branch. Its anchors are WVW-07/08, W6-06 and W6-07 planned postconditions and are re-verified at dispatch.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `apps/api/src/config/env.schema.ts:18–40` | No deployment identity, no inspector list | Composes `inspectionConfigSchema` (T05) |
| `apps/api/src/app.module.ts:20–30` | Static imports | Conditional `DevStoriesModule` (T05) |
| `apps/api/src/modules/auth/auth.guard.ts` | Authentication only | Dev authority is checked in the package read (T01, T03), never by the guard |
| `apps/worker/src/main.ts` | Worker entry (W6-07 rewrites the host) | Preview publisher wiring (T04) after W6-07 |
| `packages/foundation/cache/src/client.ts:34–38` | 100 ms command timeout, 30 s socket timeout | Consumed via W6-08 `createSubscriber` |
| `docs/technical/platform/security-and-trust-boundaries.md` | The OD-W6-3 paragraph records the bounded non-production exception | Closure note only |
| `packages/web/` | `authn`, `design-system` | Adds `story-workbench` |

## Gaps

Flagged for readiness review.

- **G1 T0 designation hook.** DWB requires the designation to be created "only at launch, in the T0 transaction". The W6-06 packet has a `holdPermitted` dependency but no inspection opt-in step and no `inspect` field. T02 amends `launch.ts` after W6-06 joins. The readiness reviewer may instead move the call into W6-06 T04 as an injected `designate` dependency, which is cleaner and removes the collision.
- **G2 Preview publisher ownership.** The W6-05 packet names W6-08 for the Redis publisher and `canDisclose`. That publisher sits here, because `canDisclose` is a designation read ([W6-08 SOURCE-MAP G4](../w6-08-http-surface/SOURCE-MAP.md#gaps)).
- **G3 Diff dependency.** DWB requires "an ordinary maintained diff library" without naming one. T03 selects `diff` (jsdiff), which is mainstream and MIT-licensed. Its pin is chosen by the custodian.
