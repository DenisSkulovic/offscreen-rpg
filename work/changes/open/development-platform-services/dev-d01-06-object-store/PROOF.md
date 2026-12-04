# DEV-D01-06 | Proof schedule

All NOT RUN at planning.

| Gate | When | Indispensable content |
| --- | --- | --- |
| C-G00 pre-commission | planner, read-only | Index digest record, current SeaweedFS 4.54 advisories/licence; OBJ owner agrees the `scripts/bootstrap-local.mjs` placement and AWS SDK settings (E2 M02 preserves OBJ runtime `maxAttempts:3`; bootstrap alone uses 1). |
| **C-G01 native feasibility (before commission; owner decision)** | separately authorized disposable fixture on Docker Desktop WSL2, synthetic credentials, owned volume/network only, cleanup of those named resources only | Pinned image accepts the exact `mini` flags; FIPS default compatible with SigV4; static IAM `${VAR}` resolution, admin vs runtime policy enforcement; listener inventory inside the container (every TCP/UDP address incl. master/filer/volume/grpc/admin/worker); only `127.0.0.1:<port>->8333` reachable from WSL client and Windows host; direct container IP and other-network peers cannot reach internal listeners; no telemetry egress; fresh external volume ownership fixed by entrypoint; data survives stop/start. Any failure holds C and returns to designer; no IAM relaxation or firewall manager. |
| C-G02 source | T01–T05 | TASKS commands with stubs only. |
| C-G03 native qualification | separate authority | H02/H03 matrix of E2 §5 (anonymous/wrong creds, cross-bucket, allowed Get/Put/List, delete/copy/rename denials, admin/IAM/ACL denial, runtime CreateBucket denial, conditional-write race, absent key vs bucket vs denial), one-shot bootstrap with injected failures, no second create, two-checkout isolation, `docker stats`/disk growth (M03). |

OBJ G02–G04, DOC H02, runtime config parser and text-versioning v2 portability remain separate holds.
