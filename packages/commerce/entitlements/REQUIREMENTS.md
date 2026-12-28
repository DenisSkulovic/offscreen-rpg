# packages/commerce/entitlements requirements

- **ID prefix:** `ENT`
- **Kind:** server package
- **Owns:** the feature catalog, which features each account holds, the operators' changes to them, and the check consumers make before a step.
- **Does not own:** who may read or act on a story ([resource authorization](../../../docs/system/identity-and-access.md#authorization)), money and spending limits ([Usage](../usage/REQUIREMENTS.md)), which operators may change an account ([Admin](../../domain/admin/README.md)), signing in ([AuthN](../../platform/authn/README.md)).

## Purpose

Entitlements answers "does this account hold this feature now?" for [access and entitlements](../../../docs/product/policies/access-and-entitlements.md).
It keeps apart the definition of a feature (the catalog), its assignment to an account and the decision a consumer receives, so that a source of assignments changes no consumer.
Consumers: nobody yet; intended are the domains whose steps a feature may stop, and Admin ([issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160)).

## Promises

- **ENT-P2** **A feature is not money.** An allowance never gives a feature, and asking changes nothing.
  For: [a feature is not money](../../../docs/product/policies/access-and-entitlements.md#invariants), [reads](../../../docs/system/data-integrity.md#required-behavior).
- **ENT-P3** **When in doubt, no.** An account that lacks a feature, a feature nobody knows and a state that cannot be read never count as holding it, and whoever asks can tell a missing feature from a failure.
  For: [when in doubt, no](../../../docs/product/policies/access-and-entitlements.md#invariants), [participants](../../../docs/product/policies/access-and-entitlements.md#participants), [authorization](../../../docs/system/identity-and-access.md#authorization).
- **ENT-P7** **One question, wherever a feature comes from.** Whoever needs to know asks Entitlements and gets yes or no, so that a feature that comes with a membership later changes nobody who asks.
  For: [Entitlements decides](../../../docs/system/identity-and-access.md#authorization), [what a membership gives](../../../docs/product/policies/membership-and-payments.md#what-a-membership-gives).

## Interface

### Offers

| Name                                                                       | Kind     | Statements                       |
| -------------------------------------------------------------------------- | -------- | -------------------------------- |
| `createEntitlementServices`                                                | function | ENT-19, ENT-31                   |
| `features.checkFeature`                                                    | method   | ENT-22 to ENT-24, ENT-35, ENT-39 |
| `FEATURES`                                                                 | constant | ENT-19, ENT-38                   |
| `EntitlementServices`, `FeatureService`, `FeatureLookup`, `FeatureRefusal` | types    | ENT-23, ENT-31                   |

### Errors

| Error                        | Means                             | What changed | Statements     |
| ---------------------------- | --------------------------------- | ------------ | -------------- |
| `refused` `feature_not_held` | The account does not hold it      | Nothing      | ENT-23, ENT-35 |
| `refused` `invalid_input`    | The feature is not in the catalog | Nothing      | ENT-22         |

### Configuration

None: the package reads no setting.

## Required behavior

### The catalog

- **ENT-38** The catalog holds no feature ([features](../../../docs/product/policies/access-and-entitlements.md#features)).
  Without it, a feature would be listed that no step asks for. (for ENT-P7)
- **ENT-22** If a call names a feature outside the catalog, it is refused with `invalid_input` and changes nothing.
  Without it, a misspelled name could pass for a feature the account holds. (for ENT-P3)

### Checking

- **ENT-39** No account holds a feature of the catalog, because nothing gives one yet.
  Without it, a name added to the catalog would be held by everybody. (for ENT-P3)
- **ENT-23** If the account does not hold the feature, `checkFeature` returns the refusal `feature_not_held`.
  Without it, a step would go ahead for an account that lacks the feature, or could not tell that from a failure. (for ENT-P3)
- **ENT-35** The refusal `feature_not_held` does not name the source of the decision.
  Without it, a step would come to depend on where features come from. (for ENT-P7)
- **ENT-24** `checkFeature` writes nothing. (inspection)
  Without it, looking at an account could change it. (for ENT-P2)

### Public surface

- **ENT-19** `@offscreen/entitlements` offers the one entry `.`, which exports at runtime exactly `FEATURES` and `createEntitlementServices`.
  Without it, a package could read the features past the check. (for ENT-P7)
- **ENT-31** The created services are exactly `features`.
  Without it, a package could be handed a second way to ask, with an answer of its own. (for ENT-P7)

## Services

A statement the row does not name holds for the package as a whole.

| Service          | Responsible for              | Statements                       | May call | Not its job                   |
| ---------------- | ---------------------------- | -------------------------------- | -------- | ----------------------------- |
| `FeatureService` | Whether an account holds one | ENT-22 to ENT-24, ENT-35, ENT-39 | none     | Who may act on a story; money |

## Files

| Folder | Holds                                        | May import from |
| ------ | -------------------------------------------- | --------------- |
| `./`   | The features, the one service and the wiring | none            |

| File                     | Its job                                                         | Must not hold                               |
| ------------------------ | --------------------------------------------------------------- | ------------------------------------------- |
| `index.ts`               | The `.` entry: the names of ENT-19 and their types              | Construction (`entitlements.module.ts`)     |
| `entitlements.module.ts` | Creates the service with the catalog (ENT-31)                   | Any call or decision (`feature.service.ts`) |
| `feature.service.ts`     | `FeatureService`: answers whether an account holds a feature    | The list of features (`feature.types.ts`)   |
| `feature.types.ts`       | The feature catalog (ENT-38) and the shapes several files share | A decision (`feature.service.ts`)           |

## Owned data

None: nothing is stored.

## Invariants

- **ENT-15** Entitlements reads no spending limit and no cost ([a feature is not money](../../../docs/product/policies/access-and-entitlements.md#invariants)). (inspection) (for ENT-P2)

## Bounds

None: a check reads nothing and its work does not grow.

## Best effort

None: every call is answered or refused.

## Concerns

| Concern                   | Answer                                                       |
| ------------------------- | ------------------------------------------------------------ |
| Authorization             | None: the caller has established the user.                   |
| Untrusted input           | ENT-22                                                       |
| Secrets and personal data | None: the user's identity is neither kept nor recorded.      |
| Concurrent calls          | None: nothing is stored or changed (ENT-24).                 |
| Repetition and retry      | None: a check changes nothing (ENT-24).                      |
| A dependency fails        | None: the package calls nothing.                             |
| Atomicity                 | None: nothing is written.                                    |
| Retention and erasure     | None: nothing is stored.                                     |
| Telemetry                 | None: a check decides nothing that an operator has to trace. |
| Paid or external calls    | None: the package calls nothing outside itself.              |

## Not required

- Giving, taking and showing features, and a record of operators' changes: none until a first feature needs them ([issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160)).
- Deciding which operators may change an account: [Admin](../../domain/admin/README.md) and [operator authority](../../../docs/product/policies/operator-authority.md).
- Money, allowances, spending limits and counting what was spent: [Usage](../usage/REQUIREMENTS.md). Whether an account may spend on real models is no feature: its allowance alone decides that.
- Capacity and rate limiting: they limit the platform, not an account's features.
- Access to a resource: the package that owns it. Holding a feature opens none ([a feature never opens a story](../../../docs/product/policies/access-and-entitlements.md#invariants)).
- Keeping one's own data readable, exportable and deletable whatever features one holds ([own data is never restricted](../../../docs/product/policies/access-and-entitlements.md#invariants)): the package that owns the data, such as [Story Play](../../domain/story-play/REQUIREMENTS.md#not-required), where a person's own export and deletion are still held for a later increment.
- Plans, tiers, purchases, rollout flags, a model per account, and stopping sign-in ([access and entitlements](../../../docs/product/policies/access-and-entitlements.md#not-required)).

## Open questions

### For the tech lead to find out

- **Needs clarification:** what does a person read when a step is stopped because they lack a feature? The [product](../../../docs/product/policies/access-and-entitlements.md#participants) says that they are told this reason, but the [list of messages](../../../docs/product/experience/reading-and-choosing.md#states) it points to has none for it. Recommended: bring the owner a wording with the first feature that stops a step. Decides: the tech lead, when to bring it. Waits: the first step that asks for a feature.
