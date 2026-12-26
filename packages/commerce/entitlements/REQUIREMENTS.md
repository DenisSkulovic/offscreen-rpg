# packages/commerce/entitlements requirements

- **ID prefix:** `ENT`
- **Kind:** server package
- **Owns:** the feature catalog, which features each account holds, the operators' changes to them, and the check consumers make before a step.
- **Does not own:** who may read or act on a story ([resource authorization](../../../docs/system/identity-and-access.md#authorization)), money and spending limits ([Usage](../usage/REQUIREMENTS.md)), which operators may change an account ([Admin](../../domain/admin/README.md)), signing in ([AuthN](../../platform/authn/README.md)).

## Purpose

Entitlements answers "does this account hold this feature now?" for [access and entitlements](../../../docs/product/policies/access-and-entitlements.md).
It keeps apart the definition of a feature (the catalog), its assignment to an account (an operator's change) and the decision a consumer receives, so that a later source of assignments changes no consumer.
Consumers: `tools/db-migrations` (`./db`). Nobody asks for or changes a feature yet; intended are Admin, which shows and changes an account's features, and the domains whose steps a feature may stop.

## Promises

- **ENT-P1** **Operators decide who holds a feature.** An operator can give one account a feature or take it away, even one that everybody has by default, and the last decision holds from the next question on.
  For: [features](../../../docs/product/policies/access-and-entitlements.md#features), [operators](../../../docs/product/policies/access-and-entitlements.md#operators), [losing a feature stops new work](../../../docs/product/policies/access-and-entitlements.md#invariants).
- **ENT-P2** **Nothing else changes.** A change touches one feature of one account: no other account or feature, no story and no money. An allowance never gives a feature, and asking changes nothing.
  For: [only the targeted account changes, a feature is not money, a feature never opens a story](../../../docs/product/policies/access-and-entitlements.md#invariants), [acting](../../../docs/product/policies/operator-authority.md#acting), [reads](../../../docs/system/data-integrity.md#required-behavior).
- **ENT-P3** **When in doubt, no.** An account that lacks a feature, a feature nobody knows and a state that cannot be read never count as holding it, and whoever asks can tell a missing feature from a failure.
  For: [when in doubt, no](../../../docs/product/policies/access-and-entitlements.md#invariants), [participants](../../../docs/product/policies/access-and-entitlements.md#participants), [authorization](../../../docs/system/identity-and-access.md#authorization).
- **ENT-P4** **A change counts once.** A change that is sent again takes effect once and gets its first answer, and no operator overwrites another's change without having seen it.
  For: [command identity](../../../docs/system/data-integrity.md#required-behavior), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-18).
- **ENT-P5** **Every change can be explained.** An operator sees each feature of an account, whether it is held, and who last changed it, when and why. No change is ever rewritten or lost from the record, which holds nothing of a story.
  For: [features](../../../docs/product/experience/operator-accounts-and-spending.md#features), [acting](../../../docs/product/policies/operator-authority.md#acting), [every action is attributed](../../../docs/product/policies/operator-authority.md#invariants), [what an operator sees](../../../docs/product/policies/operator-authority.md#what-an-operator-sees).
- **ENT-P6** **A clear answer from bounded work.** A change ends as saved, as refused for a stated reason with nothing changed, or as unknown and safe to send again, and no answer takes more work as an account's history grows.
  For: [operators](../../../docs/product/policies/access-and-entitlements.md#operators), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-18), [submitted input is size-bounded](../../../docs/system/performance-and-capacity.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).
- **ENT-P7** **One question, wherever a feature comes from.** Whoever needs to know asks Entitlements and gets yes or no, so that a feature that comes with a membership later changes nobody who asks. Only the database migrations also get the tables.
  For: [Entitlements decides](../../../docs/system/identity-and-access.md#authorization), [what a membership gives](../../../docs/product/policies/membership-and-payments.md#what-a-membership-gives), [migrations](../../../tools/db-migrations/README.md).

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
  Without it, every account would have it without an operator having decided so. (for ENT-P1)
- **ENT-21** Every feature of the catalog has an explicit kind; checking, changing and reading do not depend on it. (inspection) (no reason found)
- **ENT-22** If a call names a feature outside the catalog, it is refused with `invalid_input` and changes nothing.
  Without it, a misspelled name could pass for a feature the account holds. (for ENT-P3, ENT-P6)

### Checking

- **ENT-2** When the last change to a feature granted it, or the feature was never changed and is held by default, `checkFeature` returns no refusal ([participants](../../../docs/product/policies/access-and-entitlements.md#participants)). (for ENT-P1)
- **ENT-23** If the account does not hold the feature, `checkFeature` returns the refusal `feature_not_held`, without naming the source of the decision.
  Without it, a step could not tell a missing feature from a failure, or would come to depend on where features come from. (for ENT-P3, ENT-P7)
- **ENT-24** `checkFeature` and `readFeatures` write nothing.
  Without it, looking at an account could change it. (for ENT-P2)

### Changing

- **ENT-6** When `setFeature` names the feature's current version, or none for a feature never changed, it grants or revokes the feature and returns `updated` with the next version ([operators](../../../docs/product/policies/access-and-entitlements.md#operators)). (for ENT-P1, ENT-P6)
- **ENT-33** When `setFeature` returns `updated`, the change is recorded once, under its change identity and the new version. (for ENT-P4, ENT-P5)
- **ENT-25** If the named version is not the current one, `setFeature` is refused with `version_mismatch` and changes nothing.
  Without it, an operator would undo a change they have not seen. (for ENT-P4, ENT-P6)
- **ENT-7** When a recorded change identity arrives again with the same input, `setFeature` returns `existing` with the version that change gave, and changes nothing. (for ENT-P4)
- **ENT-27** If a recorded change identity arrives with a different input, `setFeature` returns `conflict` and changes nothing.
  Without it, an operator would be told that a change was saved which never was. (for ENT-P4, ENT-P6)
- **ENT-28** While the first call with a change identity is in progress, a repeat waits for its transaction to end.
  It then receives the answer of a repeat, or of a first call when that transaction was rolled back.
  Without it, a repeat sent too early would be refused although its change is about to be saved. (for ENT-P4)
- **ENT-9** A change to one account's feature changes no feature of another account. (for ENT-P2)
- **ENT-30** A change to one feature changes no other feature of the same account. (inspection) (for ENT-P2)

### Reading

- **ENT-10** `readFeatures` returns every feature of the catalog for one account: whether it is held, its source (`default` or `operator`), its version, and the operator, reason and time of the last change.
  A feature never changed has no version and no last change. (for ENT-P5)

### Public surface

- **ENT-19** `@offscreen/entitlements` exports at runtime exactly `FEATURES` and `createEntitlementServices`.
  Without it, a package could read the features past the check and miss what is held by default. (for ENT-P7)
- **ENT-31** The created services are exactly `features`. (for ENT-P7)
- **ENT-20** `@offscreen/entitlements/db` exports at runtime exactly the tables `entitlementChange` and `entitlementFeature`.
  Without it, the migrations would not create these tables. (for ENT-P7)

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
  Without it, one account could both hold and lack the same feature, and a repeated change could not be recognised. (for ENT-P1, ENT-P4)
- **ENT-32** The previous state in the record of a first change is the feature's default.
  Without it, nobody could tell later whether the first change altered anything, because the default may have changed since. (for ENT-P5)
- **ENT-13** A change record holds the user, the feature, the previous and the new state, the operator, the reason and the time, and no story content. (inspection) (for ENT-P5)

## Invariants

- **ENT-12** A feature's state always equals its last recorded change.
  Without it, the answer a step gets and the change an operator sees could contradict each other. (for ENT-P1, ENT-P5)
- **ENT-29** Change records are only added; the package neither rewrites nor deletes one. (inspection) (for ENT-P5)
- **ENT-14** If the account's state cannot be read, the call rejects with the database's error and never answers from the default.
  Without it, a database fault would give everybody each feature that is held by default, also those it was taken from. (for ENT-P3, ENT-P6)
- **ENT-15** Entitlements writes nothing outside its own two tables and reads no spending limit or cost ([a feature is not money](../../../docs/product/policies/access-and-entitlements.md#invariants)). (inspection) (for ENT-P2)
- **ENT-16** Of concurrent changes to one feature that name the same version, exactly one is recorded; the others are refused with `version_mismatch`.
  Without it, two operators could both be told "saved" while only one of their changes holds. (for ENT-P4)

## Bounds

- **ENT-17** **Limit:** a user or operator has 1 to 256 UTF-8 bytes, a reason 1 to 1,000, and a change identity is a UUID.
  A call outside these bounds is refused with `invalid_input` and writes nothing.
  Without it, a change could be recorded without an operator or a reason, or with a text of any size. (for ENT-P5, ENT-P6)
- **ENT-18** **Objective:** a check or a change reads and writes a fixed number of rows found by key, so neither grows with the account's history. (analysis) (for ENT-P6)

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

### Defects to fix

- **Defect:** Admin's plan still asks for a daily limit and today's use of each feature (AD-18 in [Admin](../../domain/admin/REQUIREMENTS.md), ADW-25 and ADW-26 in [Admin web](../../web/admin/REQUIREMENTS.md)). The owner ended the daily limit, the [product](../../../docs/product/experience/operator-accounts-and-spending.md#features) asks for a feature's configuration instead, and Entitlements has neither. Nothing of it is built. Target: those statements say what the product says. Decides: the tech lead, before Admin is built on Entitlements. Waits: Admin's use of ENT-6 and ENT-10.

### Questions for the owner

- **Needs clarification:** what stays when a person deletes their account? Today everything stays: which features they held, and who changed them, when and why, in the operator's own words. Choices: delete all of it, or keep only the record of what operators did, for a fixed time. Recommended: the second, with the same time as for the other records of operators' actions. Decides: the owner, with account deletion in [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). Waits: the retention of both tables.
- **Needs clarification:** what does a person read when a step is stopped because they lack a feature? The [product](../../../docs/product/policies/access-and-entitlements.md#participants) says that they are told this reason, but the [list of messages](../../../docs/product/experience/reading-and-choosing.md#states) it points to has none for it. No step asks for a feature today, so nobody meets this yet. Choices: one general message, or one for each feature. Recommended: write it together with the first feature that stops a step. Decides: the owner. Waits: the first step that asks for a feature.

### For the tech lead to find out

- **Needs clarification:** can a step still start when its feature is taken away at the same moment? The check reads without a lock, so a step may be admitted just after the change was saved; the [product](../../../docs/product/policies/access-and-entitlements.md#invariants) says that nothing new starts. Recommended: settle with the first consumer whether the check holds the state until the step is admitted. Decides: the tech lead. Waits: ENT-P1, ENT-2.
- **Needs clarification:** what protects the record of changes from everything but this package's code? The application's database login may change and delete its rows, while [no one can erase their own record](../../../docs/product/policies/operator-authority.md#invariants). Recommended: let that login only add rows, as for Admin's audit (AD-24), before Admin offers changes. Decides: the tech lead. Waits: ENT-P5, ENT-29.
- **Needs clarification:** how does a feature carry configuration? The [product](../../../docs/product/policies/access-and-entitlements.md#operators) lets an operator see and change it, and Entitlements has no place for it; no feature has any today. Recommended: add it with the first feature that needs it. Decides: the tech lead. Waits: ENT-P1, ENT-P5.
- **Needs clarification:** what is the kind of a feature for? There is one kind, "held or not"; `readFeatures` returns it and nobody reads it, and the [proposal](../../../work/open/entitlements/PROPOSAL.md) asks for it without saying what goes wrong without it. Recommended: keep it, and give it its reason with the first feature that carries configuration. Decides: the tech lead. Waits: ENT-21.
- **Needs clarification:** two cases have no statement or no test of their own. That a change which cannot be written leaves nothing behind stands only in the table of errors, and its test names ENT-14, which speaks of reading. That a repeat counts as a first call after a rollback (ENT-28) is not tested. Recommended: a statement for the first, a test for the second. Decides: the tech lead. Waits: ENT-14, ENT-28.
