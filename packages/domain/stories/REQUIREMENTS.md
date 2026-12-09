# Stories requirements

The requirement set of `@offscreen/stories`, in the [requirement-set shape](../../../.agents/rules/documentation.md#requirement-sets). It states what must hold, not how the current code does it. Product intent stays with its product owners ([entry and onboarding](../../../docs/product/experience/entry-and-onboarding.md), [profiles and settings](../../../docs/product/storyteller/profiles-and-settings.md), [navigation and stories](../../../docs/product/experience/navigation-and-stories.md)); shared authorization policy stays in [selected resource authorization](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1). The source map, realization and known gaps are in the [package README](README.md); proof lives in tests and evidence.

**Standing.** Requirements-first consolidation candidate, prepared 2026-12-09 from `main` `19de59dea` for coordinator review. Statements restate accepted intent (CAM-D01 Stories direction, WVW-04, W6-01, first-playable CONVERGENCE, AUTHZ) and the needs of actual consumers. `(not built)` marks selected intent without an implementation. **Needs clarification** marks an unresolved matter; the behavior it describes stays until its owner settles it.

## Purpose

Stories owns a story's persistent identity, who may administer, read or play it, its immutable creative configuration, and the exact source editions it adopted. Its consumers are Story Play (launch, admission capture, every participation check and the story-root lock), the API (story list and creative-option constants), the Stories web package (browser-safe shapes), Agents (the denial marker) and the migration registry (tables).

## Required behavior

**Story creation.**

- An authenticated actor creates a story with one request: a client key, a title, an exact profile revision pin, a direction (the Story Prompt or the prepared start text), at most four exact collection editions and creative settings.
- The trusted server may add an **origin** after verifying the release: a template pin, or a prepared-release pin with its invention ceiling, its recommended invention and its locks. A client body never carries an origin, a prepared ceiling or a lock.
- On success the following are created together and committed only together: the story (lifecycle `active`); one member, the actor, with administer, read and play; configuration revision 1; the story's own managed collection (one per story, owned by Document Collections); and the creation receipt.
- The same operation runs inside a caller-owned transaction, which is how Story Play's launch composes it. Outcomes decided before any provisional write are returned as values: invalid input, invalid settings, a replay, an operation conflict, or a replay refused to a removed member. Every refusal after a provisional write aborts all of the creation's writes, even when the caller catches it, and reaches the caller as the exported `StoryCreationRefused`.
- The profile revision must be selectable by the actor now. Another user's custom profile is refused as `copy-first` (it must be copied first); an unavailable one as `not-available`.
- Each new source edition must pass Document Collections' current adoption check for the actor. Any refusal is `not-available` and creates nothing.
- The story identity is derived from the actor and the client key, so a retried request names the same story.

**Configuration revisions.**

- A current administrator saves a new configuration by naming the expected current revision, a client key, the direction, the references, the creative settings and, optionally, a new profile pin. It succeeds only if the expected revision is still current. Otherwise the outcome is `stale-revision`, with the current number. The new revision is the next integer and is immutable.
- An unchanged profile pin and an unchanged reference (same collection and edition) carry forward without an upstream recheck; a changed pin or a new or changed reference needs current eligibility, as at creation. A carried reference keeps its alias. A new alias is derived by the server from the edition title and is unique within the revision.
- The invention ceiling and the locks are fixed at creation and carried by every save. A save that supplies a ceiling is refused, not ignored. The origin is recorded on revision 1 only and is never reapplied.
- A creative change governs only work admitted after it; an admission keeps the revision it captured ([changes during play](../../../docs/product/storyteller/profiles-and-settings.md#changes-during-play)). No player route saves a configuration yet (not built).

**Creative settings.**

- Every domain's invention is at or below its ceiling. A named preset must equal its expansion under the ceiling; `custom` stands for no expansion. A locked domain must keep its locked value: the release's recommended value at creation, the current value at a save. An unsupported lock is refused, never ignored.
- A custom story states its ceiling explicitly at creation; a prepared story must not, because the release supplies it. The application supplies no taste defaults.
- A violation is refused as `invalid-settings` with its issue codes, before any write.

**Admission capture.** Inside Story Play's transaction, which already holds the story root, Stories returns the exact configuration of the current revision or of a named admitted revision:

- the direction verbatim;
- the profile revision pin with exactly its skill versions and creative defaults;
- the stored settings and the resolved effective writer-facing settings (an explicit override replaces its whole top-level field; campaign permissions are never overridden by a profile);
- the origin of revision 1;
- each reference with its edition, alias and adoption identity `<collection_id>@<edition>`.

Inconsistent stored data is an integrity failure that throws; it is never a client outcome.

**Participation.**

- Administer, read and play are distinct capabilities of a member. Membership is not a grant to spend or to choose for another member.
- The current-participant check for `read` or `play` refuses an absent member and a member without the capability identically, as `AuthorityDenied`, which other packages recognize by the marker `Symbol.for('offscreen.authority-denied')`.
- A current administrator may set a member's three capabilities or remove a member. A missing story, a non-member, a non-administrator actor and a missing target all get `not-available`. The last administrator can be neither removed nor stripped of administration (`last-admin`).
- Only creation adds a member. No player route changes or removes membership yet (not built); invitations are held.

**Discovery.** An actor lists the stories they may read, newest membership first, in pages. The cursor is opaque, bound to the actor and only a position, never a grant; a malformed cursor or one issued to another actor is `invalid-cursor`. An item carries the story id, the title (a blank title reads as `Untitled story`) and the actor's read and play capabilities.

**Idempotency.**

- Each creation and each save has a receipt per actor, action and client key. Exact equality of the complete canonical intent decides a replay; a digest is only a fast path. A different intent under the same key is `operation-conflict`. The same key under the other action is an independent operation.
- A replay returns the original result (story and revision) marked as replayed, after current authority is checked: a creation replay needs current membership, a save replay current administration. A removed member learns nothing, not even a conflict.
- Concurrent identical creations produce one story; the other request replays it. Concurrent saves on one story serialize; one succeeds, and the other replays, conflicts or is stale.

## Invariants

- **No partial story.** No collection, story, member, configuration or receipt of a creation is committed without all the others, in either a Stories-owned or a caller-owned transaction.
- **Append-only history.** Configuration revisions, their references and receipts are never updated or deleted by the runtime. The current-revision pointer always names an existing revision of the same story. The story and member rows change only through the owning operations.
- **One serialization order.** Story root, then member row, then profile roots, then collection roots (each in sorted order), then Story Play rows. Membership changes and configuration saves hold the story root, so they serialize with Story Play's root holders (admission and publication).
- **Revocation is immediate.** A participant check share-locks the member row: once a removal or capability loss commits, every later check sees it, and a removal waits for checks in progress. Stories never revives a removed authority. What happens to already admitted work is Story Play's ([security policy](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1)).
- **Indistinguishable refusal.** A missing story, a non-member and a member without the capability get the same outcome from every operation.
- **Frozen adoption.** A reference pins one exact edition and is never re-resolved to a newer one. Adoption grants nothing on the source. A carried reference keeps its alias across revisions.
- **Stable provenance.** An origin pin is a complete key, version and digest, of one kind, on revision 1 only.
- **Exact text.** The direction round-trips exactly, including NUL; text that is not well-formed Unicode is refused, never repaired. Nothing is truncated.
- **Trusted inputs stay trusted.** The actor, the origin, a prepared ceiling and the locks never come from a client body.
- **Private configuration.** The direction, the creative guidance and the receipts are given only to trusted consumers. Discovery returns no configuration, and story read access does not grant the raw private prompt ([AUTHZ](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1)).
- **Erasure reaches Stories (not built).** A story's lawful erasure, and its deletion if selected, must reach every free-text copy Stories holds: the direction on every revision, the creative guidance, and the receipt intent, which today contains the direction, the title and the guidance verbatim. Story Play stores the same Story Prompt only as a digest so that its erasure can reach it ([CONVERGENCE §2.1](../../../work/designs/committee/first-playable/CONVERGENCE.md#21-command-receipts)); the copies here currently defeat that.

  > **Needs clarification.** Which owner invokes erasure, and whether it erases in place or by deleting the whole story, is open with [player data lifecycle](../../../docs/technical/platform/security-and-trust-boundaries.md#what-this-page-does-not-grant). Today the runtime has no UPDATE or DELETE on configuration or receipt rows, and every foreign key is RESTRICT.

## Bounds

All are **limits**: a request beyond one is refused, never truncated.

| Bound                           | Value                                                                                               | Standing                                                                                                           |
| ------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Direction                       | 24,000 UTF-16 code units, NUL allowed                                                               | Product requirement ([premise](../../../docs/product/experience/entry-and-onboarding.md#launch-and-first-arrival)) |
| Title                           | 1–200 code points, no NUL                                                                           | Policy                                                                                                             |
| Client key                      | 1–128 characters, no NUL                                                                            | Policy                                                                                                             |
| References per revision         | 4                                                                                                   | Policy                                                                                                             |
| Alias                           | 1–48 of `[a-z0-9-]`                                                                                 | Policy                                                                                                             |
| Locks                           | 16                                                                                                  | Policy (CONVERGENCE §5.1)                                                                                          |
| Actor user id                   | 1–256 characters                                                                                    | Policy                                                                                                             |
| Story list page                 | default 20, maximum 50; cursor at most 512 characters                                               | Policy                                                                                                             |
| Writer-facing guidance and tags | owned by Storyteller's writer-facing schema; Stories publishes the same numbers for option listings | Storyteller policy                                                                                                 |

No objective is selected.

> **Needs clarification.** There is no workload bound for discovery: memberships per actor, and list latency at that size. None is invented here.

## Not required

- Admission, decisions, execution, publication, reader projections and recovery belong to Story Play; money to Usage; managed-collection contents and source access to Document Collections; profiles to Storyteller; sign-in to authentication.
- Held, not rejected (CAM-D01 user-story register): invitations and adding members, revocation generations, personal recency, search, sort and filter, a details view, title and metadata editing, and forks.
- Receipts never expire. No expiry is required.
- **Lifecycle transitions.** `archived` and `finished` exist only as stored values: no operation sets them, and discovery does not filter by lifecycle.

  > **Needs clarification.** Archive, finish and deletion are a held capability ("STR-05, Later"). Ordinary story retirement requires an affirmative settled disposition of its operations ([AUTHZ](../../../docs/technical/platform/security-and-trust-boundaries.md#selected-resource-authorization-authz-d01-e1)). Until that capability is designed, `active` is the only reachable lifecycle.

- **Source withdrawal.** The ordinary upstream lifecycle never affects a carried reference.

  > **Needs clarification.** A security or legal withdrawal of an adopted edition is selected elsewhere: LIB fans out erasure of Story Play content. Whether a later save may still carry that reference forward, and whether a later admission may still capture it, is not decided.
