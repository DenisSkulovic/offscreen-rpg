# packages/domain/account-erasure requirements

- **ID prefix:** `AE`
- **Kind:** server package
- **Owns:** the erasure of a deleted account as a whole: which unit is asked in which order, what one run takes on, and what an operator learns of it.
- **Does not own:** what is erased and how (each unit erases its own data), when an account is due and the forgetting of its details ([Authn](../../platform/authn/REQUIREMENTS.md)), or starting the run ([Worker](../../../apps/worker/REQUIREMENTS.md)).

## Purpose

Account Erasure brings every deleted account whose 30 days are over to its end: it has each unit erase its part and the account's details go last.
It stores nothing of its own.
Consumers: none yet; the Worker is meant to start the run.

## Promises

- **AE-P1** **What was private goes.** After its 30 days, a deleted account's stories, collections, profiles and details are erased by themselves.
  For: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- **AE-P2** **Only what is due is touched.** An open account, and one that can still be restored, loses nothing.
  For: [a restored account is not erased](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- **AE-P3** **What others share stays.** A story or a collection that others use reads as before.
  For: [requests about personal data](../../../docs/product/policies/privacy-and-data.md#requests-about-personal-data).
- **AE-P4** **A failure is finished later.** What one run leaves, a later run finishes, and one account that cannot be erased holds up no other.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [recovery](../../../docs/system/durability-and-recovery.md#required-behavior).
- **AE-P5** **A stuck erasure is seen.** An operator learns that an erasure is late or failing, and learns nothing about the person.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).

## Interface

### Offers

The one entry is `@offscreen/account-erasure`.

| Name | Kind | Statements |
| --- | --- | --- |
| `createAccountErasureServices`, given the database, the logger and a clock | function | AE-14 |
| `erasureRun.eraseDueAccounts`, `ErasureRunService`: one bounded run, answered by an `ErasureRunReport` | method | AE-1 to AE-12, AE-15 to AE-17 |

### Errors

| Error | Means | What changed | Statements |
| --- | --- | --- | --- |
| The store's own error, from a run | The accounts that are due, or the late ones, cannot be asked for | What was erased stays erased | AE-8 |

A step that fails for one account is not thrown: it is recorded and counted (AE-6, AE-12).

### Configuration

None: the package reads no setting; the database, the logger and the clock are handed to it.

## Required behavior

### The run

- **AE-1** A run erases the accounts that [Authn](../../platform/authn/REQUIREMENTS.md#a-deleted-account) hands out as due (AN-123), one after another, until none is due or a [bound](#bounds) is met, and no other account. (for AE-P1, AE-P2)
- **AE-8** If the next due account or the late ones cannot be read, the run rejects with the store's error. (for AE-P5)
- **AE-11** A run answers how many accounts it erased, how many it left unfinished, and, read after them, how many are late and the age of the oldest (AN-126). (for AE-P5)

### One account

- **AE-2** For a due account, the run erases in this order: its stories, its shared memberships of collections, its own collections, its profiles, and then its details (AN-125).
  Without this order, a story would hold what another step erases, and nothing would find what is left of an account without details. (for AE-P1, AE-P4)
- **AE-3** The run leaves each story of the account that has another member ([STY-93](../stories/REQUIREMENTS.md#when-an-account-is-deleted)) and erases each that has none ([SP-492](../story-play/REQUIREMENTS.md#erasure)), until no story of the account is listed. (for AE-P1, AE-P3)
- **AE-4** The run leaves the collections that others use ([DC-168](../../platform/document-collections/REQUIREMENTS.md#named-collaboration)) and erases those of the account alone (DC-192), in each case until none remain. (for AE-P1, AE-P3)
- **AE-5** The run has the account's profiles erased ([STL-81](../storyteller/REQUIREMENTS.md#erasure)). (for AE-P1)
- **AE-6** If a step fails, or a unit answers that something is still in use, the account's turn ends: no later step runs, its details stay, and the run goes on with the next account. (for AE-P4)
- **AE-16** If a story that the run has left or erased is still listed, the account's turn ends as failed.
  Without it, the run would take the same story again and again until its time is over. (for AE-P4)
- **AE-17** If collections of an account remain after a call that left or erased none, the account's turn ends as failed.
  Without it, the run would call again and again until its time is over. (for AE-P4)
- **AE-7** A later run takes an unfinished account again from its first step, and finishes what is left. (for AE-P4)
- **AE-13** The run is started only where no program runs that takes a collection into a story without recording it ([STY-80](../stories/REQUIREMENTS.md#a-storys-settings)). (inspection)
  Without it, an erasure could be refused for as long as another story exists. (for AE-P1)

### What an operator learns

- **AE-12** When a step fails, one record names the step and the kind of failure, and holds no id of a user, story or collection and no message of an error. (for AE-P5)
- **AE-15** While any account is late (AN-126), a run writes one record with their number and the age of the oldest. (for AE-P5)

### Public surface

- **AE-14** `@offscreen/account-erasure` exports at runtime exactly `createAccountErasureServices`.
  Without it, a host could erase one account without the order and the bounds. (for AE-P2)

## Services

Account Erasure is two services: the run over accounts, and the erasure of what one account has. They differ in what they bound and in what a failure ends.

| Service | Responsible for | Statements | May call | Not its job |
| --- | --- | --- | --- | --- |
| `ErasureRunService` | One bounded run: which account is next, forgetting its details, and what is reported | AE-1, AE-6 to AE-8, AE-11, AE-12, AE-15 | `AccountContentService` | Erasing content |
| `AccountContentService` | Everything one account has beside its details, erased in order | AE-2 to AE-5, AE-16, AE-17 | none | Choosing the account; the details |

`AccountContentService` has six dependencies: the database and one operation owner for each of stories' membership, story erasure, shared collections, own collections and profiles. Their order is its one job.

## Folders

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-folder-list)).

| Folder | Holds | May import from |
| --- | --- | --- |
| `./` | The public surface, the wiring and the run | every folder |
| `content/` | The erasure of what one account has | `budget/`, `failure/` |
| `budget/` | What one run may still begin | none |
| `failure/` | What a record says of a failure | none |

## Owned data

None: nothing is stored. The record that work remains is Authn's closure of the account.

## Invariants

None: what holds whatever fails is kept by the statements of the run and by each unit's own erasure.

## Bounds

- **AE-9** **Limit:** a run takes at most 20 accounts. (for AE-P4)
- **AE-10** **Limit:** after 10 minutes a run begins no account and no story, no erasure of a collection and no further leaving of collections; an account that this cuts off is unfinished and not failed.
  Without it, a run would outlast the time for which its account is held (AN-124). (for AE-P4)

| Policy value | Value | Serves |
| --- | --- | --- |
| Accounts of one run | 20 | AE-9 |
| Time in which a run begins something | 10 minutes | AE-10 |

## Best effort

None: a run that is cut off is finished by a later one (AE-7).

## Concerns

| Concern | Answer |
| --- | --- |
| Authorization | None: the package knows no caller who asks; only an account's own closure, 30 days old, makes it due (AE-1). |
| Untrusted input | None: a run takes no input. |
| Secrets and personal data | AE-12, AE-15 |
| Concurrent calls | AE-1: Authn hands an account to one run at a time (AN-124). |
| Repetition and retry | AE-7 |
| A dependency fails | AE-6, AE-8 |
| Atomicity | AE-2: each step commits by itself, and the details go only after all others. |
| Retention and erasure | AE-2 to AE-5 |
| Telemetry | AE-12, AE-15 |
| Paid or external calls | None: only the database is called; stored pictures are [disposed of](../../ai/image-jobs/REQUIREMENTS.md) later by their owner. |

## Not required

- Ending the paid membership: ordered when the account is closed and carried out by [Billing](../../commerce/billing/REQUIREMENTS.md).
- Records of payments, of spending on models and of what operators did: they [stay for their own period](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- Deleting a single story, or an erasure on request: [open for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required).
- Copies in execution histories and backups: they [lapse](../../../docs/system/privacy-and-data-lifecycle.md#bounds).

## Open questions

### Defects to fix

- **Defect:** nothing starts the run, so no account is erased. Target: the release starts it every hour, as [background work of its kind](../../../docs/decisions/0015-background-work-mechanisms.md), and its command fails while any account is late. Decides: the tech lead, with the Worker and the release chart ([#409](https://github.com/DenisSkulovic/offscreen-rpg/issues/409)). Waits: AE-P1, AE-P5.
- **Defect:** of an account that never paid, the rows that [Billing](../../commerce/billing/REQUIREMENTS.md#owned-data) keeps only as long as the account's details stay after the run. They hold ids and states, no name or email. Target: they go too. Nothing else records that they remain, so Billing finds them by an account that no longer exists. Decides: the tech lead, in Billing ([#409](https://github.com/DenisSkulovic/offscreen-rpg/issues/409)). Waits: AE-P1.
