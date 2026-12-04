# USG-D01 | E1 construction group

Owner-ratified `1b552d7950c25b420925881272526d07ab4543c6`; [acceptance](../../../designs/open/usage/OWNER-ACCEPTANCE.md), [pass 02](../../../designs/open/usage/committee/pass-02.md). Main observation `3a596ba96994fd294cc597b0b9a235d3be163db5`. One atomic source outcome: [USG-D01-01](usg-d01-01-provider-expense-custody/CHANGE.md) PROPOSED, independent readiness pending. No commission. Ordinary target `implementation/usage`, branch `change/usg-d01-01-provider-expense-custody`; created only after explicit commission, from verified main including accepted design, reviewed packet and commission. Local branch/worktree census unobserved. No direct-main exception.

| Change | Status | Dependencies/proof |
| --- | --- | --- |
| USG-D01-01 | Proposed | DB native runtime and auth-only migration predecessor landed; MONO B1 catalog source landed, B2 held; G01 exact source/branch/census, G02 focused offline source, G03 isolated native E1 proof (separate authority), G04 Design integration acceptance. C01/H01/H02/DBF-H03/G2 held. |

One coordinator/executor, six serial tasks T01→T02→T03→T04→T05→T06. No parallel writes: tables/registry/migration/lockfile and generated artifacts, shared query interfaces and native fixture resources overlap. Shared package registry, lockfile, schema history and DB test fixture custody with DB/MONO (and other active Changes) must be verified before dispatch and under target join lock. No other design's files authorized. Source join into implementation/usage only on G02, separate G03 native proof and G04 owner acceptance before any main join or migration outside disposable qualification. Preserve all predecessor, financial and privacy gates. Default queue unchanged.
