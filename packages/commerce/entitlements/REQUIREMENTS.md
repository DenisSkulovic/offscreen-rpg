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
  For: [only the targeted account changes, a feature is not money](../../../docs/product/policies/access-and-entitlements.md#invariants), [acting](../../../docs/product/policies/operator-authority.md#acting), [reads](../../../docs/system/data-integrity.md#required-behavior).
- **ENT-P3** **When in doubt, no.** An account that lacks a feature, a feature nobody knows and a state that cannot be read never count as holding it, and whoever asks can tell a missing feature from a failure.
  For: [when in doubt, no](../../../docs/product/policies/access-and-entitlements.md#invariants), [participants](../../../docs/product/policies/access-and-entitlements.md#participants), [authorization](../../../docs/system/identity-and-access.md#authorization).
- **ENT-P4** **A change counts once.** A change that is sent again takes effect once and gets its first answer, and no operator overwrites another's change without having seen it.
  For: [command identity](../../../docs/system/data-integrity.md#required-behavior), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-18).
- **ENT-P5** **The last change can be explained, and earlier ones stay recorded.** An operator sees each feature of an account, whether it is held, and who last changed it, when and why. Every change is recorded with what it altered, is not rewritten while the record is kept, and holds nothing of a story.
  For: [features](../../../docs/product/experience/operator-accounts-and-spending.md#features), [acting](../../../docs/product/policies/operator-authority.md#acting), [every action is attributed](../../../docs/product/policies/operator-authority.md#invariants), [what an operator sees](../../../docs/product/policies/operator-authority.md#what-an-operator-sees).
- **ENT-P6** **A clear answer from bounded work.** A change ends as saved, as refused for a stated reason with nothing changed, or as unknown and safe to send again. No check and no change takes more work as an account's history grows.
  For: [operators](../../../docs/product/policies/access-and-entitlements.md#operators), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-18), [submitted input is size-bounded](../../../docs/system/performance-and-capacity.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).
- **ENT-P7** **One question, wherever a feature comes from.** Whoever needs to know asks Entitlements and gets yes or no, so that a feature that comes with a membership later changes nobody who asks.
  For: [Entitlements decides](../../../docs/system/identity-and-access.md#authorization), [what a membership gives](../../../docs/product/policies/membership-and-payments.md#what-a-membership-gives).

## Interface

### Offers

| Name                                                                                                                                             | Kind     | Statements                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ---------------------------------------------- |
| `createEntitlementServices`                                                                                                                      | function | ENT-19, ENT-31                                 |
| `features.checkFeature`                                                                                                                          | method   | ENT-2, ENT-22 to ENT-24, ENT-35, ENT-36        |
| `features.readFeatures`                                                                                                                          | method   | ENT-10, ENT-24, ENT-36                         |
| `features.setFeature`                                                                                                                            | method   | ENT-6, ENT-7, ENT-22, ENT-25 to ENT-28, ENT-36 |
| `FEATURES`, `Feature`, `FeatureKind`                                                                                                             | constant | ENT-1, ENT-21, ENT-34                          |
| `EntitlementServices`, `FeatureService`, `FeatureLookup`, `FeatureRefusal`, `FeatureView`, `FeaturesRead`, `SetFeatureInput`, `SetFeatureResult` | types    | ENT-2, ENT-6, ENT-10                           |
| `./db`: `entitlementFeature`, `entitlementChange`                                                                                                | tables   | ENT-20, ENT-37                                 |

### Errors

| Error                        | Means                                                                | What changed                            | Statements     |
| ---------------------------- | -------------------------------------------------------------------- | --------------------------------------- | -------------- |
| `refused` `feature_not_held` | The account does not hold the feature                                | Nothing                                 | ENT-23, ENT-35 |
| `refused` `invalid_input`    | The feature is not in the catalog, or an input is outside its bounds | Nothing                                 | ENT-22, ENT-36 |
| `refused` `version_mismatch` | The named version is not the current one                             | Nothing                                 | ENT-25         |
| `conflict`                   | The change identity already belongs to another change                | Nothing                                 | ENT-27         |
| The database's own error     | The state could not be read or written                               | Nothing: the caller's transaction fails | ENT-14         |

### Configuration

None: the package reads no setting; its database arrives with each call.

## Required behavior

### The catalog

- **ENT-1** The catalog holds one feature, `live_writing` ([features](../../../docs/product/policies/access-and-entitlements.md#features)).
  Without it, an operator could not give or take the one feature the product lists. (for ENT-P1)
- **ENT-34** No account holds `live_writing` by default. (no reason found)
- **ENT-21** Every feature of the catalog has an explicit kind; checking, changing and reading do not depend on it. (inspection) (no reason found)
- **ENT-22** If a call names a feature outside the catalog, it is refused with `invalid_input` and changes nothing.
  Without it, a misspelled name could pass for a feature the account holds. (for ENT-P3, ENT-P6)

### Checking

- **ENT-2** When the last change to a feature granted it, or the feature was never changed and is held by default, `checkFeature` returns no refusal ([participants](../../../docs/product/policies/access-and-entitlements.md#participants)). (for ENT-P1)
- **ENT-23** If the account does not hold the feature, `checkFeature` returns the refusal `feature_not_held`.
  Without it, a step would go ahead for an account whose feature was taken away, or could not tell that from a failure. (for ENT-P1, ENT-P3)
- **ENT-35** The refusal `feature_not_held` does not name the source of the decision.
  Without it, a step would come to depend on where features come from. (for ENT-P7)
- **ENT-24** `checkFeature` and `readFeatures` write nothing.
  Without it, looking at an account could change it. (for ENT-P2)

### Changing

- **ENT-6** When `setFeature` names the feature's current version, or none for a feature never changed, it grants or revokes the feature and returns `updated` with the next version ([operators](../../../docs/product/policies/access-and-entitlements.md#operators)). (for ENT-P1, ENT-P6)
- **ENT-33** When `setFeature` returns `updated`, the change is recorded once, under its change identity and the new version. (for ENT-P4, ENT-P5)
- **ENT-25** If the named version is not the current one, `setFeature` is refused with `version_mismatch` and changes nothing.
  Without it, an operator would undo a change they have not seen. (for ENT-P4, ENT-P6)
- **ENT-7** When a recorded change identity arrives again with the same input, `setFeature` returns `existing` with the version that change gave, and changes nothing. (for ENT-P4)
- **ENT-27** If a recorded change identity arrives with a different input, `setFeature` returns `conflict` and changes nothing.
  Without it, an operator would be told that a change was saved which never was. (for ENT-P6)
- **ENT-28** While the first call with a change identity is in progress, a repeat waits for its transaction to end.
  It then receives the answer of a repeat, or of a first call when that transaction was rolled back.
  Without it, a repeat sent too early would be refused although its change is about to be saved. (for ENT-P4)
- **ENT-9** A change to one account's feature changes no feature of another account. (for ENT-P2)
- **ENT-30** A change to one feature changes no other feature of the same account. (inspection) (for ENT-P2)

### Reading

- **ENT-10** `readFeatures` returns every feature of the catalog for one account: its kind, whether it is held, its source (`default` or `operator`), its version, and the operator, reason and time of the last change.
  A feature never changed has no version and no last change. (for ENT-P5)

### Invalid input

- **ENT-36** If a call names a text or an identity outside the bounds of ENT-17, it is refused with `invalid_input` and changes nothing.
  Without it, a change could be recorded without an operator or a reason. (for ENT-P5, ENT-P6)

### Public surface

- **ENT-19** `@offscreen/entitlements` exports at runtime exactly `FEATURES` and `createEntitlementServices`.
  Without it, a package could read the features past the check and miss what is held by default. (for ENT-P7)
- **ENT-31** The created services are exactly `features`.
  Without it, a package could be handed a second way to ask, with an answer of its own. (for ENT-P7)
- **ENT-20** `@offscreen/entitlements/db` exports at runtime the tables `entitlementChange` and `entitlementFeature`.
  Without it, the migrations would not create these tables, and no change could be saved. (for ENT-P1)
- **ENT-37** `@offscreen/entitlements/db` exports nothing else at runtime. (no reason found)

## Services

A statement the row does not name holds for the package as a whole.

| Service          | Responsible for                                                 | Statements                                                                                                            | May call | Not its job                             |
| ---------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------- |
| `FeatureService` | Which features an account holds, and operators' changes to them | ENT-1, ENT-2, ENT-6, ENT-7, ENT-9, ENT-10, ENT-12, ENT-16, ENT-22 to ENT-25, ENT-27, ENT-28, ENT-30, ENT-32 to ENT-36 | none     | Which operator may make a change; money |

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
| `feature.types.ts`                | The feature catalog (ENT-1, ENT-34) and the shapes several files share                                              | Input validation (`feature.schema.ts`)                                   |
| `feature.errors.ts`               | `ChangeIdTakenError`: undoes the state's move when the change identity is taken                                     | A refusal a caller receives (`feature.types.ts`)                         |
| `db/tables/index.ts`              | The `./db` entry (ENT-20, ENT-37)                                                                                   | A declaration (`db/tables/entitlements.table.ts`)                        |
| `db/tables/entitlements.table.ts` | Declares both tables (ENT-11)                                                                                       | Queries (`feature.repository.ts`)                                        |

## Owned data

The columns are in [the table declarations](src/db/tables/entitlements.table.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data                  | Kept until                                                                                                                                           | Erased by                                             | Statements                     |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------ |
| `entitlement_feature` | [30 days after account deletion](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted)                                      | [Nothing yet](#open-questions)                        | ENT-11, ENT-12                 |
| `entitlement_change`  | [5 years after account deletion, or longer where the law requires it](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) | [Nothing yet](#open-questions); never by this package | ENT-11, ENT-13, ENT-29, ENT-32 |

- **ENT-11** A feature state is identified by the user and the feature, a change by its change identity. (inspection)
  Without it, one account could have two states of a feature, or the identity of a saved change could be used again for another account. (for ENT-P1, ENT-P4)
- **ENT-32** The previous state in the record of a first change is the feature's default.
  Without it, nobody could tell what the first change altered: no earlier record shows it, and the default may have changed since. (for ENT-P5)
- **ENT-13** A change record holds the user, the feature, the previous and the new state, the operator, the reason and the time, and no story content. (inspection)
  Without it, nobody could tell who changed what, when and why, or a story could be read in the record. (for ENT-P5)

## Invariants

- **ENT-12** A feature's state always equals its last recorded change.
  Without it, a step could go by something other than what an operator last decided. (for ENT-P1)
- **ENT-29** Change records are only added; the package neither rewrites nor deletes one. (inspection) (for ENT-P5)
- **ENT-14** If the account's state cannot be read, the call rejects with the database's error and never answers from the default.
  Without it, a database fault would give everybody each feature that is held by default, also those it was taken from. (for ENT-P3, ENT-P6)
- **ENT-15** Entitlements writes nothing outside its own two tables and reads no spending limit or cost ([a feature is not money](../../../docs/product/policies/access-and-entitlements.md#invariants)). (inspection) (for ENT-P2)
- **ENT-16** Of concurrent changes to one feature that name the same version, exactly one is recorded; the others are refused with `version_mismatch`.
  Without it, two operators could both be told "saved" while only one of their changes holds. (for ENT-P4)

## Bounds

- **ENT-17** **Limit:** a user or operator has 1 to 256 UTF-8 bytes, a reason 1 to 1,000, and a change identity is a UUID.
  Without it, an empty reason would count as one, and a text could have any size. (for ENT-P5, ENT-P6)
- **ENT-18** **Objective:** a check or a change reads and writes a fixed number of rows found by key, so neither grows with the account's history. (analysis) (for ENT-P6)

## Best effort

None: every answer comes from committed state and every change is recorded or refused.

## Concerns

| Concern                   | Answer                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Authorization             | None: the caller has established the user or the operator; Admin decides which operator may change an account. |
| Untrusted input           | ENT-17, ENT-22, ENT-36                                                                                         |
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
- Access to stories and other resources: the owning domain. Holding a feature opens none ([a feature never opens a story](../../../docs/product/policies/access-and-entitlements.md#invariants)).
- Keeping one's own data readable, exportable and deletable whatever features one holds ([own data is never restricted](../../../docs/product/policies/access-and-entitlements.md#invariants)): the package that owns the data, such as [Story Play](../../domain/story-play/REQUIREMENTS.md#not-required), where a participant's own export and deletion are still held for a later increment.
- Plans, tiers, purchases, rollout flags, a model per account, and stopping sign-in ([access and entitlements](../../../docs/product/policies/access-and-entitlements.md#not-required)).

## Open questions

### Defects to fix

- **Defect:** a new account does not hold live writing. The owner decided that every account holds it by default and that only its allowance limits it; scripted writing is for tests. Nobody is stopped today, because no step asks for the feature. Target: ENT-34 says that every account holds it by default, and the product page says the same. Decides: settled. Waits: ENT-34.
- **Defect:** several pages still speak of a daily limit of steps, which the owner [ended](../../../work/open/entitlements/PROPOSAL.md). A person could be told of a limit that does not exist. They are AD-18 in [Admin](../../domain/admin/REQUIREMENTS.md), ADW-25 and ADW-26 in [Admin web](../../web/admin/REQUIREMENTS.md), STW-14 in [Stories web](../../web/stories/REQUIREMENTS.md), "the day's steps" in [reading and choosing](../../../docs/product/experience/reading-and-choosing.md#illustrations), the [commerce overview](../README.md), and the two planned tests of ADW-25 and ADW-26. None of it is built. Target: the limit goes from all of them, and Admin's say [what the product asks](../../../docs/product/experience/operator-accounts-and-spending.md#features). Decides: the tech lead, before Admin is built on Entitlements. Waits: Admin's use of ENT-6 and ENT-10.

- **Defect:** when a person deletes their account, nothing here is ever deleted. Target: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted): the record of what operators changed stays for 5 years, or longer where the law requires it. The features they held are details of the account and go with it after 30 days. Decides: the periods are settled; the tech lead, how. Waits: account deletion, and the retention of both tables.

### For the tech lead to find out

- **Needs clarification:** what does a person read when a step is stopped because they lack a feature? The [product](../../../docs/product/policies/access-and-entitlements.md#participants) says that they are told this reason, but the [list of messages](../../../docs/product/experience/reading-and-choosing.md#states) it points to has none for it. No step asks for a feature today, so nobody meets this yet. Recommended: bring the owner a wording with the first feature that stops a step. Decides: the tech lead, when to bring it. Waits: the first step that asks for a feature.
- **Needs clarification:** can a step still start when its feature is taken away at the same moment? The check reads without a lock, so a step may be admitted just after the change was saved; the [product](../../../docs/product/policies/access-and-entitlements.md#invariants) says that nothing new starts. Recommended: settle with the first consumer whether the check holds the state until the step is admitted. Decides: the tech lead. Waits: ENT-P1, ENT-2.
- **Needs clarification:** how can the record of changes stay when the features themselves are deleted? Each row of `entitlement_change` refers to its row of `entitlement_feature`, which cannot be deleted while a change refers to it. Recommended: change the schema when account deletion is built. Decides: the tech lead. Waits: the retention of both tables.
- **Needs clarification:** what protects the record of changes from everything but this package's code? The application's database login may change and delete its rows, while [no one can erase their own record](../../../docs/product/policies/operator-authority.md#invariants). Recommended: let that login only add rows, as for Admin's audit (AD-24), before Admin offers changes. Decides: the tech lead. Waits: ENT-P5, ENT-29.
- **Needs clarification:** how does a feature carry configuration? The [product](../../../docs/product/policies/access-and-entitlements.md#operators) lets an operator see and change it, and Entitlements has no place for it; no feature has any today. Recommended: add it with the first feature that needs it. Decides: the tech lead. Waits: ENT-P1, ENT-P5.
- **Needs clarification:** what is the kind of a feature for? There is one kind, "held or not"; `readFeatures` returns it and nobody reads it, and the [proposal](../../../work/open/entitlements/PROPOSAL.md) asks for it without saying what goes wrong without it. Recommended: keep it, and give it its reason with the first feature that carries configuration. Decides: the tech lead. Waits: ENT-10, ENT-21.
- **Needs clarification:** what goes wrong when `./db` exports one more name? The [verification rule](../../../.agents/rules/verification.md#tests-are-specification) asks for the exact names, and nobody was found whom one more would harm. Recommended: settle it once for all sets. Decides: the tech lead. Waits: ENT-37.
- **Needs clarification:** does reading an account's features stay as little work as its history grows? One query fetches them by key, but ENT-18 speaks only of a check and a change. Recommended: add the read to ENT-18 after an analysis. Decides: the tech lead. Waits: ENT-P6, ENT-18.
- **Needs clarification:** which cases still need a statement or a test? No statement says that a change which cannot be written leaves nothing behind (its test names ENT-14), nor that a version that is not a whole number from 1, a state that is neither yes nor no, or an unknown field is refused (their tests name ENT-17 and ENT-36). No test covers a repeat after a rollback (ENT-28) or a feature held by default (ENT-2); no feature is. Recommended: add them. Decides: the tech lead. Waits: ENT-2, ENT-14, ENT-17, ENT-28.
