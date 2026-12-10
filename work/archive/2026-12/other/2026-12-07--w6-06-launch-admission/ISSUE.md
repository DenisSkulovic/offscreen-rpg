# W6-06 | Launch quotes, finance-first command admission and status recovery

**State: DONE at source scope (2026-12-07); G01 and G02 pass; independent review: join, no Critical or High. T0 lock-hold p99 is W6-11's.** Task releases and proof boundaries are in the [group](../../../../open/first-playable/implementation/EPIC.md) and [TASKS](SUBTASKS.md). Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-06-launch-admission`. No paid call, provider activation, deployment or integration into main is authorized by this packet.
- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.

**Outcome.** `@offscreen/story-play` gains its production admission layer: signed quotes with a server-minted `launchId`, the finance-first launch transaction T0, the decision, opening-start and retry composers, the opening body used by production auto-advance, and the status reads that recover a lost acknowledgement. All are callable package functions; HTTP stays with W6-08.

**Measurable postconditions:**
- Two concurrent identical launches yield one story, one admission, one attempt (`start_state = pending`), one Usage operation and one receipt; both callers get the same receipt.
- The launch status read answers `launch_not_admitted` only under the lock-proven absence of [shared contracts §2.2](../../../../open/first-playable/CONVERGENCE.md#22-launch-transaction-t0); every other absence answers `launch_unknown` with `certainAfter`.
- A failure after the T0 body returns `commitUnknown`, never a refusal.

## Authority and baseline

- **Design:** [shared contracts §1.1–§1.3, §2.1–§2.3](../../../../open/first-playable/CONVERGENCE.md#1-lifecycle-launch-foundation-opening-continuation); [DUR §5, §6 (manifest integrity), §8 retry, §10 funding](../../../../open/first-playable/durable-agent-execution/E2-CANDIDATE.md#5-usage-composition); [FSX §4, §4.1, §5.1](../../../../open/first-playable/first-story-experience/E2-CANDIDATE.md#4-http-contract) (selection union, error codes, lost-acknowledgement protocol); [SCP E2](../../../../open/first-playable/starter-content/E2-CANDIDATE.md) "Verification" and "Publication" (pins, prepared launch).
- **Canon:** [spending and entitlements](../../../../../docs/technical/platform/spending-and-entitlements.md) (lock classes, `financeTransaction`, task identity).
- **Baseline:** latest `implementation/wave-vi-first-playable`; the predecessors below are joined. This branch owns the current financial packet; source tasks and proof follow [TASKS](SUBTASKS.md). Source facts: [SOURCE-MAP](SOURCE-MAP.md).

## Predecessors (exact postconditions consumed)

| Predecessor | Consumed |
| --- | --- |
| WVW-07 | `admitInTransaction` (provider-free admission), its command replay, intent preparation and admission persistence, `story_play_command`, `story_play_admission`, `story_play_attempt`, `putContent`, the command-key and content-scope lock classes, `fence` |
| WVW-08 | admission base FK; the private prepared publication body |
| W6-01 Stories successor | `creative_settings` input and the trusted `CreationOrigin` argument of `createStoryInTransaction`, which records the provenance trios; versioned launch intent label |
| W6-03 Starter content | `verifyPreparedRelease(release, pin)` (verified bytes and `start`, or stale) and `publishPreparedOpening` (the same verification, then publication), both taking the server's `readStarterRelease` result; the reader's `resolveExperience(pin)` (ceiling, recommended invention, locks, title) and `resolveTemplate(pin)` |
| W6-04 Usage composition | `@offscreen/usage/composition`: `financeTransaction`, `lockActorAndPayer`, `discoverMonetaryPolicy` and `checkCombinedAffordability` (T02a), tx-scoped `openOperation`, `inspectOperation`, and the `Admission` and `TrustedContext` types. Usage holds no price: the `priceDigest` is computed here from validated configuration (T02b) |

## Scope

- **Owned files:** `packages/commerce/usage/src/{budgets,operations,dispatch,admin}.ts` and `composition/{admission,index}.ts` with their tests (T02a); `packages/domain/story-play/src/execution/{quote-token,composition-digest,writer-policy,usage-binding}.ts`, `src/admission/{admit,quote,launch,decision,opening-start,retry,opening,status}.ts`, their tests, and one migration (expected next free number, 0011).
- **Migration:** `story_play_admission.composition_digest` (hex64; always NULL for `prepared-opening`; provider-free generated fixture admissions may be NULL, and W6-07 `bind` refuses NULL for durable execution); `story_play_attempt.usage_operation_id` (uuid, UNIQUE, nullable for provider-free fixture rows), `start_state` (`pending | started`, default `pending`), `start_requested_at`.
- **Exports:** `./admission` subpath (composers and status reads), consumed only by W6-08 and W6-07. `commitPublication` and `publishGenerated` stay unexported.
- **Injected dependencies** (each with a default; W6-10 and W6-08 supply the real providers without editing these files):
  - `holdPermitted(tx, actorId)`: refusing default, so `opening_policy = hold` is refused `hold_not_permitted`.
  - `designate(tx, actor, storyId)`: refusing default returning `inspection_not_permitted`. T04 owns `inspect` in the launch selection schema and in the selection digest ([FSX §4.2](../../../../open/first-playable/first-story-experience/E2-CANDIDATE.md#4-http-contract) already counts the inspection request in the body bound) and calls `deps.designate` inside T0 when `inspect` is requested.
  - `hints?: {storyChanged(storyId)}`: no-op default, called after a committed admission; W6-08 supplies the implementation.
- **Command identity:** built from the strict submitted effective selection, the digest of the exact quote token, `opening_policy`, consent and the inspection request. It is never rebuilt from the current release catalogue or profile head. The receipt is compared before quote expiry, release eligibility, current profile selection and publication. Stories keeps its own separate receipt.
- **One Story creation:** T0 calls `createStoryInTransaction` exactly once, with a separately validated server-owned `CreationOrigin` when the selection has one. A prepared origin carries the exact verified pin, the release ceiling, the recommended invention and the locks in canonical order. A client-supplied ceiling, lock, origin, release text or publication value is refused.
- **Generated launch:** Usage `financeTransaction`. The whole-task operation envelope is opened before the admission, attempt and receipt are inserted; the pre-generated attempt UUID is both the Usage `taskId` and the attempt id. Physical reservations belong to W6-07 T1, not T0.
- **Prepared launch:** no Usage operation and no `financeTransaction`. There is no provider expense (SCP §5 and §8 forbid synthetic Usage records); authority is Stories creation plus the launch route rate limit. A non-financial creation quota is an owner/Entitlements follow-up, not part of this Change. It is one READ COMMITTED transaction with no finance lock and no attempt, which publishes through `publishPreparedOpening` before commit. The prepared `START.md` becomes the story's Stories `direction`, from `verifyPreparedRelease(release, pin).start`; the title and summary shown to the player come from `experience.json`. Any refusal after a provisional write rolls the whole launch back, and a failure after the transaction callback completes is `commitUnknown`, as on the generated path. W6-03 content bytes and release identities do not change.
- **Native role:** the native suite runs under the disposable composition fixture role from W6-04 T07; production grants for the composed transactions are a HELD funded-activation gate ([group README](../../../../open/first-playable/implementation/EPIC.md#funded-activation-outside-construction)).
- **Excluded:** HTTP controllers, the 256 KiB route parser and the owner-tag guard (W6-08); Workflow start, `admitOpening` Activity and reconciler (W6-07); Home projection (W6-08/W6-09); quote HMAC key provisioning in shared environments (held).

## Collisions

- **Migration stream:** exclusive; serial with W6-01, W6-02, W6-04 and W6-07 generation.
- **`src/admission/admit.ts` (WVW-07):** T04 may extract concrete stages from it (command replay, the single Story creation, admission persistence) and compose them. The provider-free Wave V test entry and its guarantees stay. No second production admission path and no generic hook framework.
- **`story_play_attempt`:** W6-07 adds further columns in its own migration after this one.

## Money: platform and account only

Owner decision 2026-12-07: usage belongs to the account and is shared across its stories. Story Play builds admissions with the platform and account revisions from `discoverMonetaryPolicy`; `storyId` attributes expense and remains resource authority. No story policy initializer, new privilege, `SECURITY DEFINER` function, Usage table or migration, and no automatic pause or resume on exhaustion ([deferred](https://github.com/DenisSkulovic/offscreen-rpg/blob/f298d1694aa887eae0498890e7e63173c001a8f7/work/designs/backlog/usage-exhaustion-continuation/README.md)). T0 opens the initialization envelope; W6-07 T1 makes the first physical reservation. A prepared launch has a signed zero-cost quote with null price digest and route, and no financial operation.

**Held, not provided by this Change:** the real production authority store behind the trusted context and its role provisioning. Native qualification uses explicit test-owned authority; no permissive production default exists.

## Route

- **Tasks:** [TASKS](SUBTASKS.md), T01–T07 with T02a and T02b. **Proof:** [PROOF](VERIFICATION.md).
- **Size:** nine tasks at the upper band. Quote, T0 and status share one atomic boundary (the command-key lock and receipt), so splitting would separate the absence proof from the transaction it reasons about.

## Design-level acceptance left open

- T0 lock-hold p99 under queueing (DUR §5 capacity gate) is measured at W6-11, not here.
- Database operating preconditions of conclusive absence (single fenced primary, synchronous commit, slewed clock) are DB-owner obligations, recorded, not proven here.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged: implements ratified FSX/CONVERGENCE behavior | owner ratification |
| Technical | unchanged at planning; `spending-and-entitlements.md` already states the composed form | canon at `9ec1a05f4` |
| Code | changed: files above; negative: no export of publication bodies; an expired, foreign or rotated-out quote never admits | [PROOF](VERIFICATION.md) |
| Related | group README register at closure | link health |

## Reconciliation ledger (required before Done)

At closure: group README register; CONVERGENCE §9 status row for admission; DUR §11 Usage row marked consumed.
