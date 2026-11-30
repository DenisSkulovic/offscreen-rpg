# DV-E1-02 | source ownership

Inspected `main` `6f0bca8dc70c32e8d223758c53a680573491463f`; ratified `47fed995d1675d039b637aa99e9c4f26d63b614c`. New files/ABI in [CONSTRUCTION](../../../../open/document-versioning-foundation/CONSTRUCTION.md) and [TASKS](../../../../open/document-versioning-foundation/2026-11-29--dv-e1-02-physical-codec/TASKS.md); predecessor postconditions are not claims of existing code.

- Ratified CONTRACT §§4.1–4.2 and reviewed `representation-lab.mjs::patch,apply` are algorithm evidence, not production source. Lab sync old Node only. Existing physical store 32MiB hard ceiling from `packages/object-storage/src/object-storage.ts`; new 1,114,112 ceiling fits; no transport changes.
- 01 private `model.ts` error, `logical-record.ts` exact canonical ref/hash; new `delta.ts` copy/add, `physical.ts` strict framing/inflate, `adaptive.ts` verified policy. Node builtin zlib and setImmediate only. Reader in 03 consumes header/payload/anchor, no codec export subpath. New tests delta/physical/adaptive; 03 tests origin corrupt/missing and 04 history/size. No source drift invented; 01 postconditions mandatory. No package manifest/lock changes by 02.

- H02: `src/adaptive.ts::chooseEncoding` is the production wrapper over the only selection body `chooseEncodingWithDeltaEncoder`; latter accepts private typed encodeCandidate callback and is imported by `test/adaptive.test.mjs` via compiled relative path only. Real `applyDelta` and compression remain fixed. `src/document-versioning.ts` in 03 keeps three-argument chooseEncoding call; no consumer or package export change.
