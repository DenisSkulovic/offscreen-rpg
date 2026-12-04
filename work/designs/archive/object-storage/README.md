# OBJ-D01 | Object storage renewal

**Closed 2026-12-04 (archived):** Constructed and integrated at source scope 2026-12-04 (`d76d423cc`); native S3, DOC-H02, G02–G04 NOT RUN. Residual obligations are owned by [Foundation Wave II closure obligations](../../../../docs/technical/platform/verification-programmes.md#foundation-wave-ii-closure-obligations-2026-12-04). The text below is the dossier as it stood at closure.

**Standing:** owner-ratified 2026-12-04 for the independently defended bounded package architecture at `0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc`. [Independent pass 02](committee/pass-02.md) persisted at `09af4a319df2c0c937bdcfda4fb91ad92575db7e`; OBJ-C01-H01 resolved at design level. Canonical promotion and planning completed; source packet independently READY subject to G01 precommission confirmation, not commissioned. G01 tracked caller census and [construction packet](../../../changes/archive/2026-12/other/2026-12-04--obj-d01-01-native-storage/CHANGE.md) prepared; exact precommission checks and owner commission remain; G02–G04 and DOC-H02 remain held. DOC-H01 source custody disposition is preserved (no physical absence or deletion authority). **Existing workspace:** `packages/foundation/object-storage` (`@offscreen/object-storage`).

**Selected target:** [frozen defended E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/0f989a3ab5a5e861e7b9f643cb0cc8028d6a0bfc/work/designs/open/object-storage/E1.md); [permanent storage boundary](../../../../docs/technical/platform/persistence-and-caching.md#object-storage-boundary), [package README](../../../../packages/foundation/object-storage/README.md#accepted-renewal-target), [construction planning](CONSTRUCTION-PLAN.md). E1 and committee receipts remain frozen provenance; source and native qualification NOT RUN.

## Owner intent

A small conventional object-storage foundation for versioned text and future images, media, attachments and exports. Keep physical byte storage separate from logical revisions, domain permissions and publication. Use native S3-compatible SDK operations and ordinary infrastructure where possible; preserve useful existing implementation when it is already simple and correct.

## Scope and decisions

- Inspect the existing local filesystem and S3 adapters, conditional writes, bounded reads, object key validation, 32 MiB ceiling and injected-client tests. Decide which capabilities and adapters are justified, and whether a shared interface is proportionate.
- Establish conventional bucket/key conventions, read/write/streaming behavior, missing/error handling, immutability or conditional creation where needed, configuration/credentials, private access, and lifecycle. Examine larger objects and direct upload/download as future use cases without prematurely implementing them. Keep deletion and lifecycle policy separate from accidental transport behavior.
- Own byte transport and native object storage infrastructure requirements. Coordinate ordinary local and test deployment configuration with DEV/INFRA custody. Preserve existing durable objects, compatibility and recovery obligations; no bucket migration, destructive cleanup or resource mutation in design.
- Agree the minimum actual interface with DOC-D01 for immutable blob creation and exact reads; DOC owns content identity, representation and revision semantics. No document parser, patch codec, business metadata or domain authorization here.
- Deliver a compact native-first target and proportionate checks including conditional write races and bounded reads where required; record deferred capabilities rather than designing a general storage platform.

## Existing inputs

- [Object storage package](../../../../packages/foundation/object-storage/README.md), actual source, manifest and tests.
- [Object storage infrastructure](../../../../docs/technical/platform/object-storage-infrastructure.md), actual local/deployment configs and current consumers.
- [DOC-D01](../text-versioning/README.md) is the immediate counterpart; coordinate the minimal byte transport seam, not a second versioning API.

## Working method and authority

Dedicated ChatGPT design owner, to be assigned by the repository owner. Start from the latest published `main`, `AGENTS.md`, `CHATGPT.md`, applicable architecture, design and review rules, and the actual source/test/consumer graph. Establish the ordinary professional solution using current upstream SDK/library documentation and examples before judging inherited machinery. Preserve useful ideas and required guarantees, not necessarily source, names, packages or old proof frameworks. Prefer small native composition and a readable target tree. Resolve consequential choices in this Design before implementation planning; use proportionate review and evidence. Record exact reviewed SHA and any source drift from the previous foundation batch. Coordinate real seams with counterpart owners, not speculative interfaces.

Current authorization covers canonical promotion and implementation planning only. No runtime edits, implementation commission, live resource operation, migration, deletion, paid provider call or production exposure. The next milestone is G01 and an exact independently reviewed construction packet; no dispatch until commission. Preserve actual existing obligations and distinguish design selection, source construction and native qualification.
