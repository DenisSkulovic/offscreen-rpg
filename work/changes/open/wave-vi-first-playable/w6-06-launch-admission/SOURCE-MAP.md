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

## Gaps

- **G1 (design, consent validity).** [§1.3](../../../../designs/committee/first-playable/CONVERGENCE.md#13-advancing-from-foundation-to-opening) requires the Begin opening consent to "still be valid" for auto-advance and defines `opening_block = consent_expired`, but no design states when that consent expires. T05 builds everything else; the predicate returns to the Wave VI design coordinator before T05 completes. It is not chosen here.
- **G2 (owner, money values).** No ratified numeric phase caps exist. T02 takes `capMicrousd` per purpose as validated configuration, so the scripted environment can run and funded activation sets values by owner decision without a code change. The caps are inside the composition digest, so `bind` detects a changed value.
- **G3 (counterpart, prepared launch).** SCP's counterpart table asks DUR to confirm a zero-expense authored admission and its entitlement policy. T04's prepared branch takes no Usage step and requires only actor authority; this confirmation is recorded for the independent readiness review.
- **G4 (Usage subpath completeness).** [DUR §5](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#5-usage-composition) lists the composed functions; this Change also needs a read of the route's current `priceDigest` for quotes. W6-04 must expose it or the quote returns to planner.
