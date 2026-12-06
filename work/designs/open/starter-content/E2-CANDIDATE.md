# SCP-D01 | E2 consolidated candidate — Starter Content and Profiles

**Standing:** central convergence 2026-12-06, basis `main` `d55b89ac9`. Supersedes open alternatives in [E1](E1-CANDIDATE.md) and [source convergence](E1-SOURCE-CONVERGENCE.md); [catalogue](CATALOGUE-DRAFT.md) is the content source. Not ratified or commissioned. Shared contracts: [central convergence](../../committee/first-playable/CONVERGENCE.md) §10, §9.


> **R1 corrections (2026-12-06, after independent review):** Built-in `profile.json` may carry typed `creativeDefaults`; this needs a Storyteller revision-field amendment (C8). See [CONVERGENCE §16](../../committee/first-playable/CONVERGENCE.md#16-r1--response-to-the-independent-review-2026-12-06); §16 controls where it differs below.
## Selected
- Catalogue: Novelist (default), Earnest Absurdist, Observer, Chronicler; skills `interpret-premise`, `develop-corpus`, `reconcile-continuity`, `compose-passage`, `offer-intentions`; templates `lagoon-union`, `apartment-1997`, `last-lighthouse`, `seven-islands`, `microbial-colony`; prepared *The Bell Beneath the Tide*.
- **Content change:** remove the spoiler-marking sentence from `develop-corpus` (POC spoiler deferral).
- Built-in profiles/skills: operator publisher with immutable `storyteller_builtin_release` (source convergence §2 algorithm), `tools/storyteller-publish`, no startup seeding.
- Templates and prepared experiences: Git release data bundled into the API, `{key, version, digest}` verified at quote and launch, no database rows; retirement = delisting.
- Provenance columns in Stories configuration (WVW-04S); prepared `narrative-start` kind in `content-packages`; authored publication through `publishPreparedOpening` with zero inference and no fabricated attempt (owner D-7).
- Prepared invention maximum and locks map onto typed settings ([§9](../../committee/first-playable/CONVERGENCE.md)). Vvardenfell/Seyda Neen stay engineering fixtures.

## Pending owner decision
OD-W6-9 (approve catalogue for independent editorial review; include the prepared experience in the first release).

## Physical footprint (proposed)
```text
content/storyteller/profiles/<key>/{profile.json,PROFILE.md}       NEW ×4
content/storyteller/skills/<name>/SKILL.md                         NEW ×5
content/starter/templates/{templates.json,<key>.md}                NEW ×5
content/starter/experiences/the-bell-beneath-the-tide/**           NEW
packages/domain/storyteller/src/{db/tables.ts,builtins/**,profiles/reads.ts}   MOD/NEW
packages/domain/content-packages/src/narrative-start/**            NEW validator kind
tools/storyteller-publish/                                         NEW operator command
```
