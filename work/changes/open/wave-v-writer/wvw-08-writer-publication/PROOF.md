# WVW-08 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test; module-graph shows no new violation; the `exports` resolution check shows `commitPublication`, `publishGenerated` and `publishPreparedOpening` unreachable |
| Relation integrity native | Group acceptance | A publication whose sequence ≠ `base_sequence + 1`, or whose admission belongs to another story, is refused by the composite FK. An opening admission over a `passage` base, or a continuation over a `foundation` base, is refused by the base FK. An attempt from another admission is refused. A foundation with an ordinal or intentions is refused. An authored publication with an attempt is refused. A `foundation` on an opening admission, a passage on an initialization admission, or a generated publication on a prepared-opening admission is refused by the composite FK. A duplicate `passage_ordinal` is refused. The generated columns are `STORED` |
| CAM-Q5 native | Same | Immutable at-hand rows per publication: only parent reads and accepted changes appear; a failed attempt writes none; the recency cap is 20; a rename follows the id; removed or inaccessible documents are omitted |
| Publication atomicity native | Same | A failure at any step leaves no edition, publication, at-hand or draft change. Replay is checked before stale base: after a competing publication, the replay returns the existing publication. A stale base on a first publication rolls back. Two concurrent publishers for one admission: the second waits at the story root and returns the existing publication (replay, not stale-base or not-sealed). Also covered: an erased sealed body refuses publication with nothing written; a prepared result from another story; seal recovery after sealing; the published-passage refusal; R1-3 conversion; R1-11 admission |
| Prepared opening native | Same | `publishPreparedOpening` publishes at sequence 1 (ordinal 1, authored, no attempt, no Usage row). It refuses an admission that has an attempt. A replay returns the same publication |
| Archive and drafts native | Same | Exact version and edition. History at or before the selected publication. The foundation is labelled. A released draft stays readable as history but leaves `/drafts`. Archive reads serialize with revocation (R1-10) |
| Joint | Group acceptance | WVW-09 |
