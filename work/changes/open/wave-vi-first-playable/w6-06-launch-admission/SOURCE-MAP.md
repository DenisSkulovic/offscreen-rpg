# W6-06 | Source map

Verified 2026-12-06 on `main` `9ec1a05f4` (Usage, Models, apps) and `implementation/domain-wave-v` `26a3e2d2f` (Stories). `packages/domain/story-play` does not exist on either; its anchors are WVW-07/08 planned postconditions and are re-verified at dispatch.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/commerce/usage/src/index.ts` | Root exports only `inspectOperation` and types | W6-04 adds `./composition`; consumed here |
| `usage/src/operations.ts:219` `runTransaction`; `settlement.ts:86` | A rejection after the body finished returns `commitUnknown` | `financeTransaction` keeps this classification (W6-04); T04 propagates it |
| `usage/src/operations.ts:467` `openOperation` | Self-transacting; `findOperationByTask` makes `(taskNamespace, taskId)` idempotent by admission digest | Tx-scoped form (W6-04) with `taskNamespace 'story-play'`, `taskId = attemptId` |
| `usage/src/schemas.ts:147–167` `admissionSchema` | Fields include `priceDigest`, `executionInvocationId`, `capMicrousd`, `maxPhysicalDispatches` (1..1000), `expiresAt` | Phase cap and dispatch bound come from `WRITER_POLICY` (T02) |
| `usage/src/operations.ts:903` `inspectOperation` | Read of operation facts | Retry clearance (T05) through its tx-scoped form |
| `packages/domain/stories/src/stories/create-story.ts:71` (target) | `createStoryInTransaction(tx, actor, input)`; refusals after a provisional write throw `StoryCreationRefused` from its own savepoint; a concurrent identical request blocks on the unique key, then replays | Step 5 of T0 |
| `stories/src/participant.ts:32` (target) | `requireCurrentParticipant(tx, {storyId, userId, capability})`, member row `FOR SHARE`, throws `AuthorityDenied` | Replay, commands, status |
| `stories/src/configuration/capture.ts:37` (target) | `readCaptureForAdmission` | Admission `configuration_revision` and the composition digest inputs |
| WVW-07 (planned) `src/admission/admit.ts` `admitInTransaction` | Provider-free T0 body: command-key lock, receipt lookup, story root, content scope lock, purpose step, admission or attempt, receipt | Wrapped by T04/T05; body unchanged |
| WVW-07 (planned) `story_play_admission`, `story_play_attempt`, `story_play_command` | Columns per its CHANGE; "DUR adds the execution and finance columns at step 5" | T01 adds the start columns; W6-07 adds the rest |
| WVW-08 (planned) `publishPreparedOpening(tx, {storyId, admissionId, release})` | Requires a base-0 prepared admission with no attempt; tests pass a fixture release | Called by the prepared branch with W6-03 verified bytes |
| `apps/api/src/config/` | Zod env schema in the composition root | W6-08 adds `STORY_QUOTE_TTL` and the quote key ring; values reach T02/T03 as parameters |

## Planning questions

- **G1 consent validity — resolved.** The Begin consent is valid iff the signed `priceDigest` and route match current, the opening cap is ≤ the consented cap, the actor is still a participant, and the initialization attempt deadline has not passed (T05).
- **G2 money values — owner.** No ratified numeric phase caps exist. T02 takes `capMicrousd` per purpose and the route price as validated configuration, so the scripted environment runs and funded activation sets values by owner decision without a code change. The caps are inside the composition digest, so `bind` detects a changed value.
- **G3 prepared launch — resolved.** No Usage operation and no `financeTransaction`; authority is Stories creation plus the launch rate limit; a non-financial creation quota is an owner/Entitlements follow-up.
- **G4 price digest — resolved.** Usage holds no price; T02 computes `priceDigest` from validated configuration and uses it in the quote, `Admission`, step quote and trusted context.
