# Entitlements requirements

Component requirements of `@offscreen/entitlements`, ID prefix `ENT`. **Owns:** the feature catalog, which features each account holds, the operators' changes to them, and the check consumers make before a step. **Does not own:** who may read or act on a story (the owning domain, [resource authorization](../../../docs/system/identity-and-access.md#authorization)), money and spending limits ([Usage](../usage/REQUIREMENTS.md)), how much work the platform accepts at once or how fast one participant may ask for it (capacity and rate limiting), which operators may change an account ([Admin](../../domain/admin/README.md)), or signing in ([AuthN](../../platform/authn/README.md)). The source map, development notes and known gaps are in the [README](README.md).

## Purpose

Entitlements answers "does this account hold this feature now?" for the product policy [access and entitlements](../../../docs/product/policies/access-and-entitlements.md). An account is identified by its user. Three things are kept apart: a **feature definition** (the catalog: name, kind, default), an **assignment** (a source's statement that the account holds or lacks a feature) and the **effective decision** (what a check answers). Consumers depend only on the decision. Today exactly two sources feed it: the catalog default and the account's own last change; a later source (a subscription, an organization, a promotion, a restriction) adds an assignment and a rule for combining it in its own requirement change, and no consumer changes. Its intended consumers are the domains whose steps a feature may stop, and Admin, which will show and change an account's features for an operator; none asks it yet. Whether an account may spend on real models is not a feature: its allowance alone decides that.

## Required behavior

**The catalog.** Constrained by [features](../../../docs/product/policies/access-and-entitlements.md#features).

- **ENT-1** The catalog holds `live_writing`, a boolean feature no account holds by default. Every catalog feature has an explicit kind, and holding, revoking, versioning and recording a change (ENT-2, ENT-6 to ENT-16) do not depend on the kind. Any call naming a feature outside the catalog refuses with `invalid_input` and changes nothing.

**Checking.** Constrained by [participants](../../../docs/product/policies/access-and-entitlements.md#participants).

- **ENT-2** `checkFeature(userId, feature)` returns the effective decision, without naming its source: `held` when the user's last change to the feature granted it, or when it was never changed and the feature is held by default. Otherwise it returns `denied` with `feature_not_held`. It writes nothing.

**Changing.** Constrained by [operators](../../../docs/product/policies/access-and-entitlements.md#operators).

- **ENT-6** `setFeature` records one change to one account's feature: it grants or revokes the feature. The caller names the feature's current version, or none for a feature never changed; if that differs from the stored version, the call refuses with `version_mismatch` and changes nothing. A change gives the feature the next version, returns `updated` with it, and is recorded with the caller's change identity, the previous state (the default, for a first change) and the new state, the operator, the reason and the time.
- **ENT-7** Repeating a change identity with the same input returns `existing` with the version it gave and changes nothing; with a different input it returns `conflict` and changes nothing. This holds also for a repeat that arrives while the first call is still in progress.
- **ENT-9** A change to one account's feature never changes another account's features, or another feature of the same account (inspection while the catalog holds one feature).

**Reading.**

- **ENT-10** `readFeatures(userId)` returns every feature of the catalog for the account: whether it holds it, whether that comes from the default or an operator's change, its version (none before a change), and the last change's operator, reason and time. It writes nothing.

**Public surface.** The entries of the package's export map are the contract consumers import.

- **ENT-19** `@offscreen/entitlements` exports at runtime exactly `FEATURES` and `createEntitlementServices`. The created services carry the operations: `features.checkFeature` (ENT-2), `features.readFeatures` (ENT-10) and `features.setFeature` (ENT-6). Nothing else is exported.
- **ENT-20** `@offscreen/entitlements/db` exports at runtime exactly the tables `entitlementChange` and `entitlementFeature`. Nothing else is exported.

## Services

Entitlements is one service ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). A statement its row does not name (ENT-11, ENT-13 to ENT-15 and ENT-17 to ENT-20) holds for the package as a whole.

| Service          | Responsible for                                                 | Statements                                                | May call | Not its job                             |
| ---------------- | --------------------------------------------------------------- | --------------------------------------------------------- | -------- | --------------------------------------- |
| `FeatureService` | Which features an account holds, and operators' changes to them | ENT-1, ENT-2, ENT-6, ENT-7, ENT-9, ENT-10, ENT-12, ENT-16 | none     | Which operator may make a change; money |

## Files

Entitlements is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder | Holds                                        | May import from |
| ------ | -------------------------------------------- | --------------- |
| `db/`  | The table declarations                       | none            |
| `./`   | The features, the one service and the wiring | every folder    |

| File                              | Its job                                                                                                              | Must not hold                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `index.ts`                        | The root entry: the named exports of ENT-19.                                                                         | Construction (`entitlements.module.ts`)                                  |
| `entitlements.module.ts`          | Creates the service and its repository.                                                                              | Any call or decision (`feature.service.ts`)                              |
| `feature.service.ts`              | `FeatureService`: checks and reads features and records operators' changes in the caller's transaction.              | SQL (`feature.repository.ts`)                                            |
| `feature.repository.ts`           | The reads, locks and writes of both tables.                                                                          | What a repeated change or a stale version answers (`feature.service.ts`) |
| `feature.rules.ts`                | What is held, whether a repeated change is the same one, and the byte bound of an input text (ENT-2, ENT-7, ENT-17). | The view's shape (`feature-view.mapper.ts`)                              |
| `feature-view.mapper.ts`          | A feature's state and last change as the view of ENT-10.                                                             | Whether it is held (`feature.rules.ts`)                                  |
| `feature.schema.ts`               | The bounds of every call's input (ENT-17).                                                                           | The catalog (`feature.types.ts`)                                         |
| `feature.types.ts`                | The feature catalog (ENT-1) and the result shapes.                                                                   | Input validation (`feature.schema.ts`)                                   |
| `db/tables/entitlements.table.ts` | The `db` entry: both tables (ENT-11, ENT-20).                                                                        | Queries (`feature.repository.ts`)                                        |

## Owned data

The interface specification is the schema in [`src/db/tables/entitlements.table.ts`](src/db/tables/entitlements.table.ts); its migrations are in [`@offscreen/db`](../../foundation/db/README.md).

- **ENT-11** Entitlements is the authority for each account's feature state and its change records. A feature state is identified by the user and the feature; a change by its change identity. (inspection)
- **ENT-12** A feature's state always equals its last change. Change records are only ever added; none is rewritten or deleted.
- **ENT-13** A change record holds the user, the feature, the previous and new state, the operator, the reason and the time, and no story content. (inspection)

> **Needs clarification:** how long feature states and change records are kept after an account is deleted. Account deletion is not yet specified; it follows [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md) when it is.

## Invariants

- **ENT-14** A check returns `held` only from a successful read of the account's current state. If the state cannot be read, the check rejects and the caller's transaction fails; it never falls back to a default. (inspection)
- **ENT-15** Entitlements writes nothing outside its own data, and never reads or changes a spending limit or a cost ([a feature is not money](../../../docs/product/policies/access-and-entitlements.md#invariants)). (inspection)
- **ENT-16** Of concurrent changes to one feature that name the same version, exactly one is recorded; the others refuse with `version_mismatch`.

## Bounds

- **ENT-17** **Limit:** a user or operator is 1 to 256 UTF-8 bytes, a reason 1 to 1,000; a change identity is a UUID. A call outside these bounds refuses with `invalid_input` and writes nothing.
- **ENT-18** **Objective:** a check or a change reads and writes a fixed number of rows found by key, so neither grows with the account's history. (analysis)

## Not required

- Deciding which operators may change an account: [Admin](../../domain/admin/README.md) and [operator authority](../../../docs/product/policies/operator-authority.md).
- Money, allowances, spending limits and counting what was spent: [Usage](../usage/REQUIREMENTS.md).
- Capacity and rate limiting: they limit the platform, not an account's features.
- Access to stories and other resources: the owning domain.
- Plans, tiers, purchases, rollout flags, a model per account, and stopping sign-in ([access and entitlements](../../../docs/product/policies/access-and-entitlements.md#not-required)).
