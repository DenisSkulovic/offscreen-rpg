# W6-06 | Source map

Usage, Models and app anchors verified 2026-12-06 on `main` `9ec1a05f4`; Story Play, Stories and content anchors verified 2026-12-07 on `implementation/wave-vi-first-playable` `fc1c53e3a`.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/commerce/usage/src/index.ts` | Root exports only `inspectOperation` and types | W6-04 adds `./composition`; consumed here |
| `usage/src/operations.ts:219` `runTransaction`; `settlement.ts:86` | A rejection after the body finished returns `commitUnknown` | `financeTransaction` keeps this classification (W6-04); T04 propagates it |
| `usage/src/operations.ts` `openOperation`, `openIn` | `findOperationByTask` makes `(taskNamespace, taskId)` idempotent by admission digest; opening writes the operation envelope and no reservation | Tx-scoped form (W6-04) with `taskNamespace 'story-play'`, `taskId = attemptId` |
| `usage/src/schemas.ts:147–167` `admissionSchema` | Fields include `priceDigest`, `executionInvocationId`, `capMicrousd`, `maxPhysicalDispatches` (1..1000), `expiresAt` | Phase cap and dispatch bound come from `WRITER_POLICY` (T02b) |
| `usage/src/budgets.ts` `requiredScopes`; `operations.ts` `readSnapshot`, `checkRules`; `composition/admission.ts` | Money policy is platform and account; story rows are retained history | T02a done; T02b consumes `discoverMonetaryPolicy` |
| `usage/src/operations.ts:903` `inspectOperation` | Read of operation facts | Retry clearance (T05) through its tx-scoped form |
| `packages/domain/stories/src/stories/create-story.ts:71` (target) | `createStoryInTransaction(tx, actor, input)`; refusals after a provisional write throw `StoryCreationRefused` from its own savepoint; a concurrent identical request blocks on the unique key, then replays | Step 5 of T0 |
| `stories/src/participant.ts:32` (target) | `requireCurrentParticipant(tx, {storyId, userId, capability})`, member row `FOR SHARE`, throws `AuthorityDenied` | Replay, commands, status |
| `stories/src/configuration/capture.ts:37` (target) | `readCaptureForAdmission` | Admission `configuration_revision` and the composition digest inputs |
| `story-play/src/admission/admit.ts` `admitInTransaction` | Provider-free admission: command-key lock, receipt replay, one `createStoryInTransaction` without an origin, content scope lock, admission, attempt, receipt. `command.ts` and `intent.ts` hold the reusable lock, receipt and canonical-intent helpers | T04 extracts and composes stages; the Wave V entry keeps its behaviour |
| `story-play/src/db/tables.ts` admission, attempt, command | `story_play_attempt.started_at` defaults to the row insert time; nothing reads it | T01 added the digest and start columns (migration still to generate); W6-07 adds the rest |
| `story-play/src/publication/prepared-opening.ts` `publishPreparedOpening(tx, {storyId, userId, admissionId, collectionId, pin, release})` | Verifies the pin, then requires a base-0 prepared admission with no attempt; a stale pin throws; it checks the pin before replaying by admission | Called by the prepared branch; the command receipt is replayed first |
| `apps/api/src/config/` | Zod env schema in the composition root | W6-08 adds `STORY_QUOTE_TTL` and the quote key ring; values reach T02b/T03 as parameters |

## Planning questions

- **G1 consent validity — resolved.** The Begin consent is valid iff the signed `priceDigest` and route match current, the opening cap is ≤ the consented cap, the actor is still a participant, and the initialization attempt deadline has not passed (T05).
- **G2 money values — owner.** No ratified numeric phase caps exist. T02b takes `capMicrousd` per purpose and the route price as validated configuration, so the scripted environment runs and funded activation sets values by owner decision without a code change. The caps are inside the composition digest, so `bind` detects a changed value.
- **G3 prepared launch — resolved.** No Usage operation and no `financeTransaction`; authority is Stories creation plus the launch rate limit; a non-financial creation quota is an owner/Entitlements follow-up.
- **G4 price digest — resolved.** Usage holds no price; T02b computes `priceDigest` from validated configuration and uses it in the quote, `Admission`, step quote and trusted context.
