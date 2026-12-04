# OBJ-D01 | Object storage renewal

**Standing:** owner-selected Design investigation, 2026-12-04; not ratified, Ready or commissioned. **Existing workspace:** `packages/foundation/object-storage` (`@offscreen/object-storage`). **Kind:** renewal. Selection baseline `8925815edbfb8399cd13e1d502f4c35eee1d60d9`; re-read current main before design work.

**Current proposal:** [E1: ordinary private S3 byte storage](E1.md). Source-reviewed draft; counterpart convergence and focused review remain open. No ratification, implementation or qualification is implied.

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

This assignment is investigation and dossier authoring only. No runtime edits, implementation commission, live resource operation, migration, deletion, paid provider call or production exposure. Do not edit the previous batch's active source or shared implementation files. Preserve actual existing obligations and distinguish design selection from construction and qualification. The next milestone is a compact target proposal, ownership/source map, justified choices and proportionate acceptance boundary for owner ratification.
