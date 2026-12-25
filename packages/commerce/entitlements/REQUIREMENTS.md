# packages/commerce/entitlements requirements

- **ID prefix:** `ENT`
- **Kind:** server package
- **Owns:** the feature catalog, which features each account holds, the operators' changes to them, and the check consumers make before a step.
- **Does not own:** who may read or act on a story ([resource authorization](../../../docs/system/identity-and-access.md#authorization)), money and spending limits ([Usage](../usage/REQUIREMENTS.md)), which operators may change an account ([Admin](../../domain/admin/README.md)), signing in ([AuthN](../../platform/authn/README.md)).

## Purpose

Entitlements answers "does this account hold this feature now?" for [access and entitlements](../../../docs/product/policies/access-and-entitlements.md).
It keeps apart the definition of a feature (the catalog), its assignment to an account (an operator's change) and the decision a consumer receives, so that a later source of assignments changes no consumer.
Consumers: none yet; intended are Admin, which shows and changes an account's features, and the domains whose steps a feature may stop.

## Interface

### Offers

| Name                                                                                                                                             | Kind     | Statements                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | -------------------------------------- |
| `createEntitlementServices`                                                                                                                      | function | ENT-19, ENT-31                         |
| `features.checkFeature`                                                                                                                          | method   | ENT-2, ENT-22 to ENT-24                |
| `features.readFeatures`                                                                                                                          | method   | ENT-10, ENT-24                         |
| `features.setFeature`                                                                                                                            | method   | ENT-6, ENT-7, ENT-22, ENT-25 to ENT-28 |
| `FEATURES`, `Feature`, `FeatureKind`                                                                                                             | constant | ENT-1, ENT-21                          |
| `EntitlementServices`, `FeatureService`, `FeatureLookup`, `FeatureRefusal`, `FeatureView`, `FeaturesRead`, `SetFeatureInput`, `SetFeatureResult` | types    | ENT-2, ENT-6, ENT-10                   |
| `./db`: `entitlementFeature`, `entitlementChange`                                                                                                | tables   | ENT-20                                 |

### Errors

| Error                        | Means                                                                | What changed                            | Statements     |
| ---------------------------- | -------------------------------------------------------------------- | --------------------------------------- | -------------- |
| `refused` `feature_not_held` | The account does not hold the feature                                | Nothing                                 | ENT-23         |
| `refused` `invalid_input`    | The feature is not in the catalog, or an input is outside its bounds | Nothing                                 | ENT-17, ENT-22 |
| `refused` `version_mismatch` | The named version is not the current one                             | Nothing                                 | ENT-25         |
| `conflict`                   | The change identity already belongs to another change                | Nothing                                 | ENT-27         |
| The database's own error     | The state could not be read or written                               | Nothing: the caller's transaction fails | ENT-14         |

### Configuration

None: the package reads no setting; its database arrives with each call.

## Required behavior

### The catalog

- **ENT-1** The catalog holds one feature, `live_writing`, which no account holds by default ([features](../../../docs/product/policies/access-and-entitlements.md#features)).
- **ENT-21** Every feature of the catalog has an explicit kind; checking, changing and reading do not depend on it. (inspection)
- **ENT-22** If a call names a feature outside the catalog, it is refused with `invalid_input` and changes nothing.

### Checking

- **ENT-2** When the last change to a feature granted it, or the feature was never changed and is held by default, `checkFeature` returns no refusal ([participants](../../../docs/product/policies/access-and-entitlements.md#participants)).
- **ENT-23** If the account does not hold the feature, `checkFeature` returns the refusal `feature_not_held`, without naming the source of the decision.
- **ENT-24** `checkFeature` and `readFeatures` write nothing.

### Changing

- **ENT-6** When `setFeature` names the feature's current version, or none for a feature never changed, it grants or revokes the feature and returns `updated` with the next version ([operators](../../../docs/product/policies/access-and-entitlements.md#operators)).
- **ENT-33** When `setFeature` returns `updated`, the change is recorded once, under its change identity and the new version.
- **ENT-25** If the named version is not the current one, `setFeature` is refused with `version_mismatch` and changes nothing.
- **ENT-7** When a recorded change identity arrives again with the same input, `setFeature` returns `existing` with the version that change gave, and changes nothing.
- **ENT-27** If a recorded change identity arrives with a different input, `setFeature` returns `conflict` and changes nothing.
- **ENT-28** While the first call with a change identity is in progress, a repeat waits for its transaction to end.
  It then receives the answer of a repeat, or of a first call when that transaction was rolled back.
- **ENT-9** A change to one account's feature changes no feature of another account.
- **ENT-30** A change to one feature changes no other feature of the same account. (inspection)

### Reading

- **ENT-10** `readFeatures` returns every feature of the catalog for one account: whether it is held, its source (`default` or `operator`), its version, and the operator, reason and time of the last change.
  A feature never changed has no version and no last change.

### Public surface

- **ENT-19** `@offscreen/entitlements` exports at runtime exactly `FEATURES` and `createEntitlementServices`.
- **ENT-31** The created services are exactly `features`.
- **ENT-20** `@offscreen/entitlements/db` exports at runtime exactly the tables `entitlementChange` and `entitlementFeature`.

## Services

A statement the row does not name holds for the package as a whole.

| Service          | Responsible for                                                 | Statements                                                                                                          | May call | Not its job                             |
| ---------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------- |
| `FeatureService` | Which features an account holds, and operators' changes to them | ENT-1, ENT-2, ENT-6, ENT-7, ENT-9, ENT-10, ENT-12, ENT-16, ENT-22 to ENT-25, ENT-27, ENT-28, ENT-30, ENT-32, ENT-33 | none     | Which operator may make a change; money |

## Files

| Folder       | Holds                                        | May import from |
| ------------ | -------------------------------------------- | --------------- |
| `db/tables/` | The table declarations                       | none            |
| `./`         | The features, the one service and the wiring | every folder    |

| File                              | Its job                                                                                                             | Must not hold                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `index.ts`                        | The `.` entry: the names of ENT-19 and their types                                                                  | Construction (`entitlements.module.ts`)                                  |
| `entitlements.module.ts`          | Creates the service and its repository (ENT-31)                                                                     | Any call or decision (`feature.service.ts`)                              |
| `feature.service.ts`              | `FeatureService`: checks and reads features and records operators' changes in the caller's transaction              | SQL (`feature.repository.ts`)                                            |
| `feature.repository.ts`           | The reads, locks and writes of both tables                                                                          | What a repeated change or a stale version answers (`feature.service.ts`) |
| `feature.rules.ts`                | What is held, whether a repeated change is the same one, and the byte bound of an input text (ENT-2, ENT-7, ENT-17) | The view's shape (`feature-view.mapper.ts`)                              |
| `feature-view.mapper.ts`          | A feature's state and last change as the view of ENT-10                                                             | Whether it is held (`feature.rules.ts`)                                  |
| `feature.schema.ts`               | The bounds of every call's input (ENT-17)                                                                           | The catalog (`feature.types.ts`)                                         |
| `feature.types.ts`                | The feature catalog (ENT-1) and the shapes several files share                                                      | Input validation (`feature.schema.ts`)                                   |
| `feature.errors.ts`               | `ChangeIdTakenError`: undoes the state's move when the change identity is taken                                     | A refusal a caller receives (`feature.types.ts`)                         |
| `db/tables/index.ts`              | The `./db` entry (ENT-20)                                                                                           | A declaration (`db/tables/entitlements.table.ts`)                        |
| `db/tables/entitlements.table.ts` | Declares both tables (ENT-11)                                                                                       | Queries (`feature.repository.ts`)                                        |

## Owned data

The columns are in [the table declarations](src/db/tables/entitlements.table.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data                  | Kept until                                            | Erased by                                             | Statements                     |
| --------------------- | ----------------------------------------------------- | ----------------------------------------------------- | ------------------------------ |
| `entitlement_feature` | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions)                        | ENT-11, ENT-12                 |
| `entitlement_change`  | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions); never by this package | ENT-11, ENT-13, ENT-29, ENT-32 |

- **ENT-11** A feature state is identified by the user and the feature, a change by its change identity. (inspection)
- **ENT-32** The previous state in the record of a first change is the feature's default.
- **ENT-13** A change record holds the user, the feature, the previous and the new state, the operator, the reason and the time, and no story content. (inspection)

## Invariants

- **ENT-12** A feature's state always equals its last recorded change.
- **ENT-29** Change records are only added; the package neither rewrites nor deletes one. (inspection)
- **ENT-14** If the account's state cannot be read, the call rejects with the database's error and never answers from the default.
- **ENT-15** Entitlements writes nothing outside its own two tables and reads no spending limit or cost ([a feature is not money](../../../docs/product/policies/access-and-entitlements.md#invariants)). (inspection)
- **ENT-16** Of concurrent changes to one feature that name the same version, exactly one is recorded; the others are refused with `version_mismatch`.

## Bounds

- **ENT-17** **Limit:** a user or operator has 1 to 256 UTF-8 bytes, a reason 1 to 1,000, and a change identity is a UUID.
  A call outside these bounds is refused with `invalid_input` and writes nothing.
- **ENT-18** **Objective:** a check or a change reads and writes a fixed number of rows found by key, so neither grows with the account's history. (analysis)

## Best effort

None: every answer comes from committed state and every change is recorded or refused.

## Concerns

| Concern                   | Answer                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the caller has established the user or the operator; Admin decides which operator may change an account. |
| Untrusted input           | ENT-17, ENT-22                                                                                                 |
| Secrets and personal data | ENT-13                                                                                                         |
| Concurrent calls          | ENT-16, ENT-28                                                                                                 |
| Repetition and retry      | ENT-7, ENT-27                                                                                                  |
| A dependency fails        | ENT-14                                                                                                         |
| Atomicity                 | ENT-6, ENT-12                                                                                                  |
| Retention and erasure     | [Open question](#open-questions)                                                                               |
| Telemetry                 | None: a change is its own record (ENT-13), and database calls are traced by the database package.              |
| Paid or external calls    | None: the package calls only its database.                                                                     |

## Not required

- Deciding which operators may change an account: [Admin](../../domain/admin/README.md) and [operator authority](../../../docs/product/policies/operator-authority.md).
- Money, allowances, spending limits and counting what was spent: [Usage](../usage/REQUIREMENTS.md). Whether an account may spend on real models is no feature: its allowance alone decides that.
- Capacity and rate limiting: they limit the platform, not an account's features.
- Access to stories and other resources: the owning domain.
- Plans, tiers, purchases, rollout flags, a model per account, and stopping sign-in ([access and entitlements](../../../docs/product/policies/access-and-entitlements.md#not-required)).

## Open questions

- **Needs clarification:** how long feature states and change records are kept after an account is deleted, and what erases them. Decides: the owner, with account deletion in [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). Waits: the retention of both tables.
