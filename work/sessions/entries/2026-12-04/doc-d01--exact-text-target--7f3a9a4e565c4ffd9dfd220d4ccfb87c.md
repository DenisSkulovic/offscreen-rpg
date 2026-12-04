# DOC-D01 | exact text revision target proposal

**Date:** 2026-12-04 (Europe/Vilnius). **Owner direction:** own DOC-D01 through ratification and planning. Preserve Git-inspired immutable text histories, adaptive snapshots/deltas, independent forks and exact retrieval, broaden Markdown to arbitrary UTF-8, keep Library/campaign/publication outside, coordinate OBJ-D01; design only, no source changes or object deletion.

**Proposed (not ratified):** `text-versioning` single workspace, exact fixed primitive header plus raw UTF-8 body and SHA-256 identity, 512 KiB text limit, no structured JSON/JCS in new format, same two-GET anchor algorithm and existing bounded COPY/ADD/zlib framing, conditional write plus readback, no mutable heads, no new dependency. New versioned namespace; do not remove v1 reader or rename before verified custody and consumer disposition. No domain semantics, Git server, GC or source implementation.

**Evidence:** reviewed main `f2cb74638afd9e74da67c32d34fd752f6d958a3c`, current source and contract, workspace manifests, test cases and historical representation lab and qualification receipt at frozen revisions. Historical 11,000-revision comparison and native E1 evidence support reuse but do not prove v2. Current behavioral tests NOT RUN; local/unpublished state and live object/ref inventory unobserved. No native resource operations or remote writes. See [target proposal](../../../designs/open/text-versioning/E1-DRAFT.md).

**Next:** independent review, OBJ seam acknowledgement, v1 custody and full local import/path map before any source-removal commission; then owner ratification and bounded construction planning. No automatic successor commission.
