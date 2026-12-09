# STO-PUB-01 | Independent built-result review 01

Date: 2026-12-09. Reviewer: ChatGPT, independent of the candidate author. Repository DenisSkulovic/offscreen-rpg; branch `change/sto-pub-01-publisher-integrity`; exact candidate `8a0c769b127bf244ec8966b05eb565d0eb57c509`; baseline and main `c359f5b92`. Verdict: **REVISE.** The publisher architecture, transaction classification, recovery, operator commands and source organization are accepted and preserved. Recorded by the candidate author as received.

## Findings

- **H01 (High). Manifest not validated.** `publishBuiltinProfile` does not apply `builtinManifestSchema` before writing. Counterexample: `manifest.skills = []` with `prepared.skills = []` passes correspondence, `profileContentSchema` permits an empty skill set, and the built-in publishes contrary to the minimum-one-skill requirement. Validate with the existing schema before any write, use the validated manifest throughout, refuse explicitly, and add native negatives for an empty skill set and a duplicate manifest skill name with zero writes.
- **M01. Prepared blobs not exactly the tree's.** Require the prepared blob hashes to be exactly the distinct hashes the tree references, refuse duplicate or extra entries, verify the actual UTF-8 byte length against the declared size, and avoid redundant hashing.
- **M02. A refused skill commits its new blobs.** When the stored-byte check finds a corrupted reused blob, blobs the same skill inserted are committed. Roll them back with an ordinary local mechanism; strengthen the corrupted-shared-blob witness to assert unchanged version and blob counts.
- **M03. CLI failure boundary.** Keep per-profile continuation for unexpected failures; never print unrestricted exception messages from database-bearing paths, including the outer catch; do not classify an arbitrary exception as definitive nonpublication. Witness with a sentinel secret.
- **L01.** A release records its operator; a revision records the operator that created it, so an unchanged-content release does not change revision attribution.
- **L02.** Distinguish `invalid-content` from `body-mismatch` accurately.

## Disposition

All applied in `fix(storyteller): validate the manifest, exact blobs and safe CLI failures (STO-PUB-01 review 01)`; see the CHANGE's correction section.
