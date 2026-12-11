# W6-10 | Source map

Verified 2026-12-06 on `main` `9ec1a05f4` and `implementation/domain-wave-v` `26a3e2d2f`.

`packages/domain/story-play` does not exist on either branch. Its anchors are WVW-07/08, W6-06 and W6-07 planned postconditions and are re-verified at dispatch.

| Anchor                                                     | Verified fact                                                      | Planned delta                                                               |
| ---------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `apps/api/src/config/env.schema.ts:18–40`                  | No deployment identity, no inspector list                          | Composes `inspectionConfigSchema` (T05)                                     |
| `apps/api/src/app.module.ts:20–30`                         | Static imports                                                     | Conditional `DevStoriesModule` (T05)                                        |
| `apps/api/src/modules/auth/auth.guard.ts`                  | Authentication only                                                | Dev authority is checked in the package read (T01, T03), never by the guard |
| `apps/worker/src/main.ts`                                  | Worker entry (W6-07 rewrites the host)                             | Preview publisher wiring (T04) after W6-07                                  |
| `packages/foundation/cache/src/client.ts:34–38`            | 100 ms command timeout, 30 s socket timeout                        | Consumed via W6-08 `createSubscriber`                                       |
| `docs/technical/platform/security-and-trust-boundaries.md` | The OD-W6-3 paragraph records the bounded non-production exception | Closure note only                                                           |
| `packages/web/`                                            | `authn`, `design-system`                                           | Adds `story-workbench`                                                      |

## Planning questions (resolved at readiness)

- **G1 T0 designation hook — resolved.** W6-06 T04 owns `inspect` in the selection schema and digest and calls an injected `designate(tx, actor, storyId)` with a refusing default; this Change only supplies providers (T02). No `launch.ts` edit.
- **G2 Preview publisher ownership — resolved.** The Redis preview publisher and `canDisclose` are here, because `canDisclose` reads the designation ([W6-08 SOURCE-MAP G4](../w6-08-http-surface/SOURCE-MAP.md#planning-questions-resolved-at-readiness)); the W6-05 packet is reconciled.
- **G3 Diff dependency — resolved.** `diff` (jsdiff): mainstream, MIT, ships types, server-side only. The custodian pins it.
- **G4 Capabilities read — resolved.** `GET /api/dev/capabilities` in `DevStoriesModule`; `/me` is unchanged.
- **G5 Deployment enum — resolved.** `offscreenDeploymentSchema` lives in `packages/domain/story-play/src/deployment.ts`, landed by W6-10b T03; T01 extends it.
