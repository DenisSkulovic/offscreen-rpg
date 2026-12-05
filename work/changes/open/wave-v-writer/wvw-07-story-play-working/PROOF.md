# WVW-07 | Proof

All NOT RUN at planning.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Package build, typecheck and test; module-graph shows no new violation; db-migrations and db tests |
| WSP-Q1 native | Group acceptance | CAS race; fence after replacement; lost acknowledgement resolved from the receipt (provider level); intent mismatch held; read-your-writes; tombstone masking; move keeps the id; path reuse after removal and discard; fresh id at a reused path; discard-then-recreate token uniqueness; stale base read refused |
| FND-Q1 / FND-Q2 / WSP-Q2 | Same | No host or absolute path; CAS between read and write; each provider error maps to its class |
| FND-Q5 (in-process part) | Same | Two runtimes with separate pools and trackers; the cross-Activity part is held for step 5 |
| AUTHZ-Q1 | Same | Per-provider negatives |
| R1-10 / R3 native | Same | Read and revocation serialization (two connections); `resolveWorkingEffect` after sealing; R1-1 removal capture; R1-2 discard token; 8 MiB working-body ranking |
