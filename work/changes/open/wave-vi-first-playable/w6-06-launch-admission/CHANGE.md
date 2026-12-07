# W6-06 | Launch quotes, finance-first command admission and status recovery

**State: COMMISSIONED — task releases and proof boundaries in the [group](../README.md) and [TASKS](TASKS.md).** Implementation branch `implementation/wave-vi-first-playable`; Change branch `change/w6-06-launch-admission`. Dispatch only under the group commission; no paid call, deployment or integration into main is authorized.
- **Kind:** implementation.
- **Authority:** owner ratification of the Wave VI designs and shared contracts at `7aa286d42` (2026-12-06), scope: design, canon promotion and construction planning.

**Outcome.** `@offscreen/story-play` gains its production admission layer: signed quotes with a server-minted `launchId`, the finance-first launch transaction T0, the decision, opening-start and retry composers, the opening body used by production auto-advance, and the status reads that recover a lost acknowledgement. All are callable package functions; HTTP stays with W6-08.

**Measurable postconditions:**
- Two concurrent identical launches yield one story, one admission, one attempt (`start_state = pending`), one Usage operation and one receipt; both callers get the same receipt.
- The launch status read answers `launch_not_admitted` only under the lock-proven absence of [shared contracts §2.2](../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0); every other absence answers `launch_unknown` with `certainAfter`.
- A failure after the T0 body returns `commitUnknown`, never a refusal.

## Authority and baseline

- **Design:** [shared contracts §1.1–§1.3, §2.1–§2.3](../../../../designs/committee/first-playable/CONVERGENCE.md#1-lifecycle-launch-foundation-opening-continuation); [DUR §5, §6 (manifest integrity), §8 retry, §10 funding](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#5-usage-composition); [FSX §4, §4.1, §5.1](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#4-http-contract) (selection union, error codes, lost-acknowledgement protocol); [SCP E2](../../../../designs/open/starter-content/E2-CANDIDATE.md) "Verification" and "Publication" (pins, prepared launch).
- **Canon:** [spending and entitlements](../../../../../docs/technical/platform/spending-and-entitlements.md) (lock classes, `financeTransaction`, task identity).
- **Baseline:** latest `implementation/wave-vi-first-playable`; the listed Wave V and W6 predecessors are joined. The active Change branch owns the current corrected financial packet; source tasks and proof follow [TASKS](TASKS.md), with T05/T06 parallel after the shared receipt and eligibility contract. Source facts: [SOURCE-MAP](SOURCE-MAP.md).

## Predecessors (exact postconditions consumed)

| Predecessor | Consumed |
| --- | --- |
| WVW-07 | `admitInTransaction` (provider-free T0 body), `story_play_command`, `story_play_admission`, `story_play_attempt`, `putContent`, the command-key and content-scope lock classes, `fence` |
| WVW-08 | admission base FK; `publishPreparedOpening(tx, …)` body |
| W6-01 Stories successor | `creative_settings` and provenance trios on `createStoryInTransaction` input; versioned launch intent label |
| W6-03 Starter content | trusted release resolvers `verifyPreparedRelease(pin)` (verified bytes and `start`) and the `StarterRelease` reader's `resolveExperience(pin)` and `resolveTemplate(pin)`, returning verified content or `selection_stale` |
| W6-04 Usage composition | `@offscreen/usage/composition`: `financeTransaction`, `lockActorAndPayer`, `checkCombinedAffordability`, tx-scoped `openOperation`, `inspectOperation`, and the `Admission` and `TrustedContext` types. Usage holds no price: the `priceDigest` is computed here from validated configuration (T02) |

## Scope

- **Owned files:** `packages/domain/story-play/src/execution/{quote-token,composition-digest,writer-policy,usage-binding}.ts`, `src/admission/{quote,launch,decision,opening-start,retry,opening,status}.ts`, their tests, and one migration (expected next free number).
- **Migration:** `story_play_admission.composition_digest` (hex64; NULL exactly for `prepared-opening`); `story_play_attempt.usage_operation_id` (uuid, UNIQUE, nullable for Wave V fixture rows), `start_state` (`pending | started`, default `pending`), `start_requested_at`.
- **Exports:** `./admission` subpath (composers and status reads), consumed only by W6-08 and W6-07. `commitPublication` and `publishGenerated` stay unexported.
- **Injected dependencies** (each with a default; W6-10 and W6-08 supply the real providers without editing these files):
  - `holdPermitted(tx, actorId)`: refusing default, so `opening_policy = hold` is refused `hold_not_permitted`.
  - `designate(tx, actor, storyId)`: refusing default returning `inspection_not_permitted`. T04 owns `inspect` in the launch selection schema and in the selection digest ([FSX §4.2](../../../../designs/open/first-story-experience/E2-CANDIDATE.md#4-http-contract) already counts the inspection request in the body bound) and calls `deps.designate` inside T0 when `inspect` is requested.
  - `hints?: {storyChanged(storyId)}`: no-op default, called after a committed admission; W6-08 supplies the implementation.
- **Prepared launch:** no Usage operation and no `financeTransaction`. There is no provider expense (SCP §5 and §8 forbid synthetic Usage records); authority is Stories creation plus the launch route rate limit. A non-financial creation quota is an owner/Entitlements follow-up, not part of this Change. The prepared `START.md` becomes the story's Stories `direction`, written in T0 from `verifyPreparedRelease(pin).start`; the title and summary shown to the player come from `experience.json`.
- **Native role:** the native suite runs under the disposable composition fixture role from W6-04 T07; production grants for the composed transactions are a HELD funded-activation gate ([group README](../README.md#funded-activation-outside-construction)).
- **Excluded:** HTTP controllers, the 256 KiB route parser and the owner-tag guard (W6-08); Workflow start, `admitOpening` Activity and reconciler (W6-07); Home projection (W6-08/W6-09); quote HMAC key provisioning in shared environments (held).

## Collisions

- **Migration stream:** exclusive; serial with W6-01, W6-02, W6-04 and W6-07 generation.
- **`src/admission/admit.ts` (WVW-07):** T04 wraps it; its body stays provider-free and is not rewritten.
- **`story_play_attempt`:** W6-07 adds further columns in its own migration after this one.

## Route

- **Tasks:** [TASKS](TASKS.md), T01–T07. **Proof:** [PROOF](PROOF.md).
- **Size:** seven tasks at the upper band. Quote, T0 and status share one atomic boundary (the command-key lock and receipt), so splitting would separate the absence proof from the transaction it reasons about.

## Design-level acceptance left open

- T0 lock-hold p99 under queueing (DUR §5 capacity gate) is measured at W6-11, not here.
- Database operating preconditions of conclusive absence (single fenced primary, synchronous commit, slewed clock) are DB-owner obligations, recorded, not proven here.

## Planned specification and implementation delta | planned-impact.v1

| Plane | Disposition | Evidence |
| --- | --- | --- |
| Product | unchanged: implements ratified FSX/CONVERGENCE behavior | owner ratification |
| Technical | unchanged at planning; `spending-and-entitlements.md` already states the composed form | canon at `9ec1a05f4` |
| Code | changed: files above; negative: no export of publication bodies; an expired, foreign or rotated-out quote never admits | [PROOF](PROOF.md) |
| Related | group README register at closure | link health |

## Reconciliation ledger (required before Done)

At closure: group README register; CONVERGENCE §9 status row for admission; DUR §11 Usage row marked consumed.
