# SCP-D01 | Starter Content and Profiles — current candidate

**Standing (2026-12-06):** independently defended: the catalogue, including the prepared experience, passed the creative and editorial review the owner directed (OD-W6-9; review D at `92553581a`, [record](../reviews/2026-12-06-independent-review.md)). Ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Built at source scope and present on `main`: the Storyteller built-ins (§3, W6-02) and the templates, prepared experience and release reader (§4–§5, [W6-03](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--w6-03-starter-content/ISSUE.md)); not published to any real environment or accepted. The `content-packages` requirements now live in its [package README](../../../../../../packages/domain/content-packages/README.md#requirements). Source facts as cited in §3.3. No content publication or seeding is authorized. Shared contracts are owned by [central convergence](../CONVERGENCE.md): lifecycle and `publishPreparedOpening` (§1, §3.1), creative settings (§5), POC spoiler deferral (§6), packet amendments (§7), decisions (§8).

## 1. Target and creative thesis

The smallest real starter catalogue a first story needs, provisioned through existing owners: built-in Storyteller profiles with a sensible default, built-in craft skills, reviewed prompt templates and one prepared experience. No new package and no CMS.

The catalogue is creative product design and an architectural test. A sensibility is how a writer notices, interprets, composes, takes initiative and treats continuity. It is not a genre, an executable mode, a model route or a permission set. A skill is craft guidance used when relevant, not a profile or a pipeline stage. A template is an editable starting point for verbatim player intent. A prepared experience is a complete authored composition with exact sources, direction, constraints and opening; a template is never relabelled as one. Built-ins are authored with the same capabilities users have and get no special writer runtime.

| Built-in key | Creative center | Distinctive behavior |
| --- | --- | --- |
| `novelist` (default) | felt experience, relationships, causality, interiority where applicable | patient development, earned escalation, understated consequences |
| `earnest-absurdist` | serious consequences of improbable premises | disciplined internal logic; humor from sincere responses, not a joke per line |
| `observer` | ordinary life, patterns, small changes | room for routine and silence; no compulsory arc |
| `chronicler` | history, ensembles, institutions, long consequences | shifting focus where authorized, legible causal chains, selective records |

The four profiles have the same capabilities and boundaries: ordinary Markdown, presentation and exact skill references. Their differences are creative data, not separate system prompts, tool surfaces, agent classes, rules, schedules or budgets.

**Skills** (five original Agent Skills-format bundles, `name` and `description` front matter only, no scripts, no `allowed-tools`, no forced loading, no skills UI): `interpret-premise`, `develop-corpus`, `reconcile-continuity`, `compose-passage`, `offer-intentions`. They address distinct tasks and are used only when useful; a quiet continuation may need none. All four profiles attach the same five. The strict profile in `packages/ai/agents/src/skills/parse.ts` (names match directory, bounded scalar front matter, valid UTF-8, no executable expectation) is validated natively before publication.

**Templates** (five editable premises, original text): `lagoon-union`, `apartment-1997`, `last-lighthouse`, `seven-islands`, `microbial-colony`. The sixth breadth input, `BAH`, is an evaluation input only, never advertised as a guaranteed playable experience.

**Prepared experience:** *The Bell Beneath the Tide*, a small original narrative-only composition (location-centered coastal settlement, three authored documents, verbatim opening, three offered intentions; no SRD, sheet, dice, clock or generated initialization). The text is the [catalogue](CATALOGUE.md); prepared content is never a prompt asking a model for similar prose.

No count is a product limit. Portraits, typed settings, custom editing and sharing, richer skills, prepared worlds and later prepared catalogue stay required scope; the first catalogue is text-only presentation (owner agreement on text-only first presentation is part of OD-W6-9).

### 1.1 Breadth walkthroughs and falsifiers

Paper scenarios and later bounded proof inputs; no provider output is claimed. One human member chooses an exact offered intention without owning a fictional actor. Choices are identified by decision, publication, option and member. No mandatory subject, pronouns, body, inventory, clock or rules. A change of narrative focus is a writing operation when allowed; a change of participation authority is not. A request needing unsupported authority is refused honestly before admission where known, never silently converted into a conventional character adventure.

| Premise | Example next passage | Example offered intentions | Falsifies neutrality |
| --- | --- | --- | --- |
| Fish have unionized | dock dispute with institutional sincerity | hear the delegation; examine the disputed contract; leave negotiations overnight | required humanoid player or quest; enforcing wages mechanically; a named NPC per fish |
| Apartment building, 1997 | noticeboard and a small kindness; a laundry dispute over weeks | follow the dispute; linger with the caretaker; the next ordinary evening | forced hero, combat, mandatory crisis or clock, viewpoint authority transfer |
| Last lighthouse keeper | empty harbor changes the keeper's rounds; a signal convention | examine the signal; record the weather and continue; prepare a reply | deciding who the keeper is beyond established facts; required quest, risk, inventory; prose time as timer |
| Republic of seven islands | council deliberation after a shipping dispute; conflicting records | hear the smaller islands; defer the vote; focus on the compromise | universal actor identity or inventory; legislature simulator; forcing the final vote |
| Colony of microorganisms | a nutrient boundary advances | explore a gradient; remain sheltered; attend to a neighboring colony | humanoid vocabulary, compulsory individual, molecular simulation, unwarranted anthropomorphism |
| `BAH` (exact three UTF-16 units) | a coherent imaginative interpretation if supportable | context-dependent after published setup | rejecting for lack of character, world, title or genre; padding or changing the input; claiming every premise is playable |

Crossovers: run all four profiles against the same premise (Chronicler on the lighthouse, Novelist on the colony without making microbes people, Observer on the fish without compulsory escalation, Absurdist on apartment regulations). Profile-specific directory names, choice counts, scene length or mandatory arcs fail this test. Intention counts are not fixed (1..4 for a published decision); the earlier central journey's 2–5 and character-shaped examples are examples, not schema.

## 2. Placement

```text
content/storyteller/profiles/<key>/{profile.json, PROFILE.md}
content/storyteller/skills/<name>/SKILL.md
content/starter/templates/{templates.json, <key>.md}
content/starter/experiences/bell-beneath-the-tide/{experience.json, START.md, documents/*.md, opening.md}
```


## 3. Built-in profiles and skills: operator publisher

Profiles and skills are database-owned by Storyteller and published by an operator, not seeded.

- **Authoring:** reviewed files in Git (a manifest per release, bounded valid UTF-8 bytes). Never read mutable Git at runtime and never seeded at API start, migration or story creation.
- **Operator command:** `tools/storyteller-publish`, under existing tools custody, calling a small Storyteller `src/builtins/` module. Authority is the operator's runtime credential outside the user API; no manifest flag, caller-supplied identity or fake user member. No remote operator endpoint or startup job.
- **Immutable release record:** `storyteller_builtin_release(profile_id, source_sequence, manifest_digest, revision_id, operator, created_at)`, primary key `(profile_id, source_sequence)`, positive bounded sequence, 64-hex digest, exact `(profile_id, revision_id)` pair enforced by FK or unique pair (no cross-profile graft). The operator is audit, not the replay key. There is no current-release pointer: the largest recorded sequence under the root lock is current. Rows are kept even when a new sequence has identical content and points at the same revision.
- **Identity:** built-in root id is `uuidV5(PROFILE_ROOT_NAMESPACE, canonicalJson(['builtin', key]))`, domain-separated from the custom four-element tuple, with unique non-null `builtin_key` (already present in the source schema; native proof pending). The release digest is `canonicalDigest` over the fixed ordered tuple `['offscreen-builtin-profile-v1', key, sequence, name, description, portraitIdentityOrNull, profileByteLength, profileBodySha256, creativeDefaultsSha256OrNull, sortedSkillPairs]` (the defaults hash is over their canonical JSON)``, each skill pair `[name, sourceVersion, treeDigest]`, UTF-8 without normalization, lowercase hex. Skill `sourceVersion` is a human maintainer label; the native tree digest is skill identity; the runtime `skill_version.version` ordinal is allocated by publish and is never assumed equal to `sourceVersion`. Source commit or artifact digest is recorded for audit, not semantic identity.
- **Default:** the active head of `novelist`. If it is absent, archived or corrupt the result is "unavailable", never a silent fallback, a first-list pick or a background seed; existing stories stay playable. An explicitly selected, otherwise eligible profile is still selectable when the default is unavailable. Changing the default key is a product decision plus a reviewed server change.
- **Copies:** built-ins follow existing copy-first; user copies are independent resources, never modified by a publication.

### 3.1 Publication algorithm

1. **Prepare outside the DB lock.** Verify operator capability. Validate the strict manifest, key, positive sequence, name, description, presentation, exact body SHA, `creativeDefaults` against the shared `WriterFacingSettingsV1` schema (closed, NUL-free, bounded), and skill `{name, sourceVersion, treeDigest}` set. Run `prepareSkill` once; compare actual name with manifest key and directory and the canonical tree digest with the reviewed digest. Refuse mismatched source, duplicate mounted skill names (two versions of one name), malformed text including NUL for these bodies, and unsupported media or metadata. Do not re-read mutable source between validation and storage.
2. **Publish skills.** Factor persistence of an already validated `PreparedSkill` out of `src/skills/publish.ts` behind its ordinary wrapper and publish each required skill under its existing per-name transaction lock. When reusing an immutable version, verify stored tree and every blob's content, hash and size (a conflict or no-op is not integrity proof); a mismatch is an operator-visible refusal, never a rewrite. Skill transactions finish before profile exposure. A skill left by a failed profile publication is inert and reusable; there is no batch-wide atomicity and no cleanup deletion. No network or asset fetch under locks.
3. **Root.** Insert the built-in root `ON CONFLICT DO NOTHING`, then lock it `FOR UPDATE`; verify kind, key and id (a unique-key conflict with another id is an integrity refusal). Initial root, revision and release row commit together. Content uses `profileContentSchema` and `insertRevision`; the presentation map is empty until a supported portrait exists (no arbitrary URL, no null stored in the map). Activation is separate from content: the first release is active; later publishes preserve archive status.
4. **Release check before head freshness.** Same sequence, same digest: return the original release and revision. Same sequence, different digest: conflict. Sequence at or below the maximum with no record: stale refusal. Higher sequence: append an immutable revision only if name, description, body, presentation, canonical `creativeDefaults` or exact skill set changed; otherwise point the new release row at the existing head. Revision, skill links and release row commit atomically. No operator reactivation and no implicit retirement on manifest omission. After an unknown commit acknowledgement, resolve by primary read of exact key, sequence and digest; absence during uncertainty is not evidence of no effect. Report per profile `published`, `replayed`, `refused` or `unknown`; one failed item never becomes a default fallback.
5. **Retirement and reads.** Archive or re-enable only changes root availability under the same lock; selected stories keep exact immutable profile and skills; new acquisition rejects an archived root; no hard delete. A newer revision may omit or replace a skill, and old digests and blobs stay available. `resolveBuiltinRelease(key, sourceSequence, digest)` gives the trusted exact mapping used by prepared sources (current eligibility is validated at new acquisition, not at ordinary captured use). The selectable list predicate is `active AND (builtin OR member.role = 'OWNER')`, applied before pagination, returning the exact head revision id and presentation (no N+1) with a separate page-independent default result; existing `listProfiles` stays general browse.

A partial initial catalogue is not ready for creation until the default and its skills exist; API liveness is not catalogue readiness.

### 3.2 Profile creative defaults

Each built-in `profile.json` carries typed `creativeDefaults`: the writer-facing fields of [shared contracts §5](../CONVERGENCE.md#5-creative-settings). Candidate values are in the [catalogue](CATALOGUE.md#typed-creative-defaults-profilejson-creativedefaults-candidate) and are part of the editorial review. They take part in identity everywhere the profile body does:

- **Release digest:** the `manifest_digest` covers the canonical JSON of `creativeDefaults` (sorted keys, no insignificant whitespace) as well as the body and skill set. Changing the defaults changes the digest.
- **Revision:** a Storyteller profile revision gains `creative_defaults jsonb NULL`, an amendment for STO review. Revision equality (step 4) compares the canonical form.
- **Copy-first:** copies the defaults with the body. A custom profile's owner edits both through the same revision save.
- **Validation:** uses the shared schema, both at publication and at custom save.
- **Precedence:** the defaults sit below player overrides and campaign permissions. Nothing is inferred from profile Markdown.

### 3.3 Source facts (relative to `packages/domain/storyteller/` on `implementation/domain-wave-v` at `cd5921334`, an integration target and not `main`)

| Source | Fact | Consequence |
| --- | --- | --- |
| `src/db/tables/` | `storyteller_profile_builtin_key_key` unique on nullable key; CHECK present iff built-in; exact revisions, association PK, native skill digest and `(name, version)` unique | no duplicate index; native proof remains |
| `src/db/queries.ts` | `lockRoot`, `headRevision`, `exactRevision`, `insertRevision` write revision and skill rows in one tx; receipts are actor/action/key scoped | reuse; a platform release has a different identity from a user mutation |
| `src/profiles/schemas.ts`, `src/canonical.ts` | 8 KiB body, UTF-16 metadata bounds, at most 8 distinct skills, `uuidV5`, `PROFILE_ROOT_NAMESPACE`, `canonicalJson/Digest`; presentation is a string map | reuse digest and UUID code |
| `src/profiles/create-profile.ts`, `src/profiles/sharing.ts` | `createRoot` creates CUSTOM plus human OWNER; `canEdit`/`canManage` custom only | never call ordinary create/save/archive with a fake owner; the publisher is a distinct operator command in the same owner |
| `src/skills/prepare.ts`, `src/skills/persist.ts`, `src/skills/blob-store.ts` | `prepareSkill` (`prepare.ts`) collects the Mastra tree once; `publishSkill` (`persist.ts`) owns its tx, per-name advisory lock and digest replay; the blob store keeps the first copy on conflict | no parallel skill publisher; no nested tx |
| `src/skills/skill-source.ts` | exact ids to native composite; rejects missing or same-name mounts | bundles need unique mount names |
| `src/profiles/selection.ts` | `requireSelectableProfileInTransaction` share-locks the root; built-in or OWNER active; exact revision pair; `readProfileRevision` verifies digest and returns exact skill ids | selection and replay match; an explicit still-eligible older pin may be acquired |
| `src/profiles/reads.ts`, `src/index.ts` | `listProfiles` lacks the head revision id; `getProfileRevision` is public-head only; no default or release resolver is exported | add the narrow selectable and default read of §3.1 step 5 |

**Conflicting skill names:** Storyteller already refuses a profile whose skill set has conflicting mount names on create, save and restore (`skillSetRefusal`, `packages/domain/storyteller/src/profiles/mutation.ts`), so a built-in release relies on that existing refusal.

**Receipt alternatives rejected:** revision-only metadata cannot retain no-op releases or resolve an old manifest; a generic actor receipt keyed by operator lets two operators publish one sequence differently and would need a platform subject and typed sequence rules; startup or migration seeding couples deployment to reviewed content and cannot express independent publication. A small explicit relation is clearer than any of them and duplicates no user idempotency.

## 4. Templates and prepared experiences: release data

Both are reviewed Git files bundled into the API build, not database rows. Rejected: a DB template store (adds tables, write credentials, operator lifecycle and tests to curated static data with no user template editing and no need for instant global rollout), profile rows or plain prefill (they conflate guidance or composition with player intent and cannot capture provenance), a CMS, Redis cache, mutable file volume and startup seeding. Choose a DB-backed active read acquired in transaction only if the owner requires an instantly coordinated global cutoff or user-created templates. Static retirement takes effect when rollout finishes and is never an emergency security or legal withdrawal path.

- **Identity:** `{key, version, digest}`. `version` is a positive source sequence and the digest is SHA-256 over a fixed tuple (templates: `[format, key, version, title, summary, bodyByteLength, bodySha256]`; prepared: every authored field and byte). Same key and version with different bytes fails release validation against the prior reviewed inventory. Old versions are retained for provenance and not listed.
- **Verification:** the server resolves the exact version and digest from its trusted artifact at quote and again at launch. Wire spellings proposed to First Story Experience and Stories: `profilePin:{profileId, revisionId}`, `templatePin:{key, version, digest}`, `experiencePin:{key, version, digest}`; one pin per source. These are inputs to server acquisition, never client-granted authority. The quote returns the effective exact selection (an omitted profile resolves `novelist` once at quote and is never re-resolved at Begin) and does not reserve funds or a grant.
- **Retirement is delisting.** An unknown, mismatched or delisted pin on a new launch returns `409 selection_stale`, preserving the editable text and letting the player clear attribution as a new choice. A still-serving older release may accept its own active version during rollout. A completed admitted launch replays from its receipt before current eligibility is checked; current story access is still required. Existing stories keep exact provenance, and prepared stories keep their copied bytes; no story depends on the current catalogue.
- **Provenance columns** (Stories, CONVERGENCE §7): nullable all-or-none trios `template_key/version/digest` and `prepared_key/version/digest` on the immutable story configuration. They are origin, not active policy, and are never reapplied on save, retry, continuation or fork. The publication records `prepared_release` (CONVERGENCE §3.1). Launch canonical digest covers the exact submitted prompt and optional pin.
- **Template behavior:** a template prefills a fully editable form. The submitted text is the player's actual intent (up to 24,000 UTF-16 units); clearing it never silently restores the template; an edited template remains "started from this template", not a byte-equality claim. Template text is creative input, never a rule, authority or funding consent. A static GET returns `{key, version, digest, title, summary, text}`; a profile suggestion is a nonbinding hint and never switches the profile.
- **Catalogue reads** cannot grant a story, create a collection, start a model or reserve funds; the browser never sends the prepared body set.

## 5. Prepared experience

**Schema.** A `narrative-start` kind in the pure `content-packages` validator, beside (not loosening) the strict v1 start schema, which requires a rules reference, up to eight world mounts and legacy world-root hashes and so cannot certify narrative eligibility. A narrative-start package has: `START.md`, ordered supporting documents, `opening {passage, offeredIntentions 1..4}` (visible label and stored intention text), `inventionMaximum`, `locks` and `recommendedProfileKey`. It needs no rules or world-package root, no dummy rules pin and no mutable world root, and fails closed on unsupported required policy or mechanics. The recommended profile resolves through `resolveBuiltinRelease` to an exact source sequence and digest, never latest.

**Settings mapping.** The prepared `inventionMaximum` and `locks` are the CONVERGENCE §5.1 `inventionCeiling` and `locks`, validated as `invention[d] ≤ inventionCeiling[d]`; a locked field equals the release value; a missing required ceiling or unsupported lock is a pre-admission refusal. Reference adoption alone never infers a ceiling. For this experience the [catalogue](CATALOGUE.md#prepared-experience-draft--the-bell-beneath-the-tide) declares the ceiling and the recommendation per domain: `broad` only for characters and history, so a mystery can develop without a pre-existing hidden answer; the recommendation is one step below the ceiling everywhere; no locks. That is release metadata, not a global default.

**Publication.** Published through CONVERGENCE §3.1 `publishPreparedOpening` with zero inference (decision D-7): server-verified release bytes, the base-0 slot, no attempt, no Usage operation, and no fabricated Run, seal, attempt or settlement; sequence 1 with provenance `authored`. The generated predicate is never weakened and there is no general raw publish operation or developer trust flag. Concurrent identical launches yield one root, config and publication; two separate launches yield independent corpora, members and decisions with no cross-story mutation. Funding and entitlement for a zero-provider-expense authored admission stay with Stories and Usage. `START.md` mixes orientation and direction; direction about focus or agency is never admitted world fact, and attributed uncertainty in supporting records stays uncertainty (a rumor is not a settled fact). Optional reference editions (0–4, Product Library) are allowed, and none is required here.

**Draft discriminator** (UTF-8 bytes of the catalogue text, LF, trailing newline; offline structural evidence only, not native validation or creative evaluation; changing a byte requires recomputing):

| Component | Bytes | SHA-256 |
| --- | ---: | --- |
| START.md | 1346 | `d8b176b73c18bfc17ce55776961097aeb9328603de9df8c843a2b3b7cc446c4d` |
| larkwater.md | 514 | `e92b5a12f77ebbbf46dcbcfb02f451271032dd3e42ac4d9491c1214140aa95a9` |
| the-bell-custom.md | 624 | `8809e2ed3caf72d0f6900512141ae638106954b2f63e68fe6a77e85c68bad8f8` |
| caretaker.md | 535 | `519cd9d7984107f992a73851d3efa766c884127150d224749b447bc677574739` |
| opening | 788 | `521e871a2bcac1b8e95806710a9d1a283b2e0150d758cc1850d9be3ea60bb30b` |

3,807 bytes plus the three intention pairs.

## 6. Engineering fixtures and licensing

`content/worlds/vvardenfell-poc/`, `content/starts/seyda-neen-prisoner/` and `content/rules/srd-5.2.1-subset/` stay engineering-only and are not shipped as starter content: they use commercial game-setting names, so any distribution proposal needs a rights review. SRD 5.2.1 CC BY 4.0 attribution stays per `NOTICE.md`. The catalogue is original (no SRD, borrowed setting, external text or generated portrait) and needs independent editorial and IP review before publication; no legal clearance is claimed. Nothing is deleted or altered.

## 7. Creative authority carried by this content

- The application supplies no taste defaults. The catalogue never narrows the 24,000 UTF-16 unit prompt, which includes NUL; transport and storage (route-bounded HTTP, escaped canonical text, not raw PG text or lossy JSONB) are owned by Stories and First Story Experience (a 64 KiB default parser cannot carry 144,000 escaped bytes). Writer-context proof must include the maximum profile, premise, a skill catalog of eight links, tools and policy.
- Explicit original-world invention policy (default `open-world`, owner direction OD-W6-8a) is CONVERGENCE §5. Profiles and templates never silently invent typed permissions.

## 8. Counterpart obligations

| Owner | Obligation |
| --- | --- |
| Storyteller / WVW-03 | verify the unique built-in key and its negative native proof; add `creative_defaults jsonb NULL` to the profile revision, to the strict `profileContentSchema` and `normalizeContent`, with custom save digests covering it and its bounds enforced in schema parse; publication verifies root id and `builtin_key` after the lock, because an untargeted `ON CONFLICT DO NOTHING` also swallows a key conflict (negative test: same key, different id); `storyteller_builtin_release` has a composite FK `(profile_id, revision_id)` to the revision's existing unique `(profile_id, id)`; a new selectable read beside the unchanged `listProfiles`; the `src/builtins/` module, default read and resolver; the duplicate-mount seam. Counterpart review 2026-12-06: accepted with these conditions |
| Stories (Campaign) | a Stories successor Change (no WVW-04 amendment): `creative_settings` NOT NULL with a defaulted migration; template and prepared provenance trios with all-or-none CHECKs, and a non-null prepared release on a prepared publication; a versioned launch intent label, because the new fields change the canonical intent; `publishPreparedOpening` verifies release bytes through the built-in release or static reader, then calls `commitPublication` under the same lock order and replay-by-admission rule, never accepting an `authored` flag from a caller (WVW-07 admission must accept the attempt-less authored kind); no weakened generated predicate. Counterpart review 2026-12-06: accepted with these conditions |
| First Story Experience | adopt the three pin shapes; the missing-default and older-eligible-pin behavior; `409 selection_stale`; no mandatory preview, Start or character; expose the supported invention policy without a wizard |
| Durable execution and Usage | confirm zero-provider-expense authored admission and entitlement policy; no synthetic Usage record or finance bypass; the development hold applies only to actual creative initialization unless the owner extends it (then a real foundation commit plus a separately authorized zero-generation opening transition, never a fake writer run) |
| Product Library | optional 0–4 exact reference editions; ordinary archive disclosure of authored corpus; no starter shelf required |
| Workbench and streaming | authored launches show actual publication and origin and "not applicable" for execution evidence, with no invented attempt timeline or counters |
| `content-packages` | the pure `narrative-start` validator and static template reader (no DB or Next dependency) |

## 9. Decisions and selected choices

| Choice | State |
| --- | --- |
| Catalogue and prepared experience | owner direction OD-W6-9: independent editorial review, prepared experience included; review D defended it |
| Profile selection | owner direction D-6: optional selector, server `novelist` default, exact pin at quote; no fallback to another profile |
| Template and prepared publication | selected: reviewed static release data. A DB-backed catalogue is reconsidered only if an instant global cutoff becomes a requirement |
| Built-in publisher | selected: dedicated immutable release record and operator command. Rejected: an actor-scoped generic receipt, and startup seeding |
| First presentation | selected: text only. Portraits follow once a media path exists; they stay required scope |

## 10. Editorial review obligations

Review D performed this review and defended the catalogue at `92553581a`. An independent editorial reviewer (not the author) checks: voice distinctness across the four profiles, that no profile or skill assumes a humanoid, character or fixed form, the template and prepared texts, IP and rights, and the authoring of each profile's typed `creativeDefaults`. The review does not run models.

## 11. Proof (all NOT RUN)

| Case | Expected result | Owner |
| --- | --- | --- |
| Structural | bodies within 8 KiB; name 120 and description 512 characters; five distinct skill names; prompts within 24,000 units; UTF-8; no NUL; native strict skill validation | Storyteller native |
| Concurrent publishers, same key, sequence and digest | one root, one release and revision, no fake owner; a different digest at the same sequence refuses | Storyteller native |
| Higher sequence with identical content, then a real change; old replay | same revision for no-op, one new revision for a change, old release exact, no reactivation | Storyteller native |
| Source changed between prepare and store, tree digest mismatch, colliding names, corrupt reused blob | refused before profile exposure; no rewrite; no duplicate mount | Storyteller native |
| Archive vs selection (two connections), missing default vs eligible explicit profile, older exact pin after head advance | root lock orders acquisition; no fallback; filter before pagination; no latest substitution | Storyteller, Stories |
| `creativeDefaults` changed alone; invalid or NUL-bearing defaults; copy-first of a profile with defaults | new digest and new revision; refused at publish and at custom save; the copy carries identical canonical defaults | Storyteller native |
| Unknown commit acknowledgement; failed skill or profile write; replay by another operator | no partial root or duplicate revision; exact readback; no destructive cleanup | Storyteller native |
| Edited, stale or cleared template; replay after release change | original premise persisted; attribution exact or absent; no second story | FSX, Stories |
| Prepared launch repeated, concurrent or independent | one story, corpus, publication and decision per launch; exact opening and three intentions; no provider call or money record; a client-supplied authored body is refused; a generated seal cannot enter the authored branch | Stories, DUR, Library, FSX |
| Malformed artifact, retired source, incompatible settings | no story and no finance effect | `content-packages`, Stories |
| World-neutral scripted scenarios for all six premises | no forced subject, body, rules, time or template; unsupported authority refused honestly | Stories, FSX (no paid calls) |
| Creative quality | paired same-premise profiles distinguish taste; multi-turn callbacks; no all-skills-every-turn; blinded human review | separate paid-call authorization required |

## 12. Footprint (proposed)

```text
content/storyteller/profiles/<key>/{profile.json,PROFILE.md}       NEW x4
content/storyteller/skills/<name>/SKILL.md                         NEW x5
content/starter/templates/{templates.json,<key>.md}                NEW x5
content/starter/experiences/bell-beneath-the-tide/**           NEW
packages/domain/storyteller/src/{db/tables.ts,builtins/**,profiles/reads.ts}   MOD/NEW (one relation, 4-7 modules)
packages/domain/content-packages/src/narrative-start/**            NEW validator kind
tools/storyteller-publish/                                         NEW operator command
```

No new package, dependency, service, registry, CMS, startup seed or deletion. Exact paths follow the joined Storyteller source.

## 13. Provenance

Earlier drafts, counterpart checkpoints and the original central §10 are in Git: [E1 candidate](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/starter-content/E1-CANDIDATE.md), [source convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/starter-content/E1-SOURCE-CONVERGENCE.md), [original central §10](https://github.com/DenisSkulovic/offscreen-rpg/blob/d753ea81bca5e98e9f941738babf112c7113adc8/work/designs/committee/first-playable/CONVERGENCE.md). Product anchors: [entry and onboarding](../../../../../../docs/product/experience/entry-and-onboarding.md), [vision](../../../../../../docs/product/foundations/vision.md), [profiles and settings](../../../../../../docs/product/storyteller/profiles-and-settings.md), [library and workbench](../../../../../../docs/product/storyteller/library-and-workbench.md), [Storyteller direction](../../2026-12-10--domain-capabilities/storyteller/PROFILE-DIRECTION.md).
