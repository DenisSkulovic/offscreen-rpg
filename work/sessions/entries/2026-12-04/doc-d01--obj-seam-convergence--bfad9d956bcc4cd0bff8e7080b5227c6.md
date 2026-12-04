# DOC-D01 | accept OBJ seam and delimit custody hold

**Date:** 2026-12-04 (Europe/Vilnius). **Owner direction:** continue design investigation after publication, not ratification or source commission.

**Observed:** main `ff0926bfe4facec90ec7a81f37f07a0ce3cbad18` contains DOC draft and OBJ proposal. Compared 11 intervening commits from `f2cb74638afd9e74da67c32d34fd752f6d958a3c`; no DOC/OBJ runtime changes. Legacy DOC isolation fixture changed, outside default discovery. Current three app manifests still do not declare the foundations. Local checkout, exhaustive references and actual retained storage remain unobserved.

**Decisions:** DOC accepts published OBJ two-operation conditional/bounded seam, optional signal, explicit fixture subpath including built child-process import, unchanged existing object keys and error semantics. No new runtime API or enclosing cancellation framework; distinguish 30s per-call budget from logical operation budget. Existing v1 custody unknown, so source removal and rename remain held. No changes to OBJ-owned files. Notify OBJ counterpart using this recorded acknowledgement.

**Evidence:** scratch Node 22.16.0 logical-format specimen PASS for nine exact text cases, three input refusals, malformed UTF-8, lexical identity, siblings/different parent and stable hashes; max-generation header 153 bytes and max-body record 524442 bytes. Not actual package/pinned Node or provider verification. Current source tests NOT RUN. No live operations, migration, deletion or runtime edits.

**Next:** independent review of the reconciled bounded DOC proposal at its actual published SHA; local custodian verifies exact references and old data custody before replacement/rename. Separate owner ratification and implementation planning remain pending. See [current draft](../../../designs/open/text-versioning/E1-DRAFT.md).
