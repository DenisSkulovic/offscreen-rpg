# Local object store hardening | deferred design proposal

**State:** deferred 2026-12-10, when the [DEV-D01 design](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--dev-d01-platform-services/PROPOSAL.md) closed. Not selected or commissioned.

**Reason for deferral.** The local S3 that was built is a simpler single SeaweedFS `server` container for one checkout's scripted story play ([development environment](../../../infra/development/REQUIREMENTS.md#required-behavior)). Its issue, DEV-D01-06 ([packet](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--dev-d01-platform-services/implementation/dev-d01-06-object-store/ISSUE.md)), was never commissioned, and its feasibility check C-G01 failed on the points below.

**Revisit when** a second developer, shared machine or untrusted process needs the local object store, or before it holds anything other than disposable development data.

**Target recorded by the ratified E2 (2026-12-04).**

- Static fine-grained IAM: the runtime identity may only GetObject, PutObject and ListBucket; a separate operator identity creates buckets. No delete, admin, bucket creation or dynamic IAM at runtime, and no implicit credentials.
- Internal SeaweedFS listeners isolated, unnecessary protocols and telemetry disabled.
- An explicitly created external volume with one-shot custody: a fresh generation receipt, durable attempted state before mutation, one signed CreateBucket, and refusal (never repair or retry) on missing, unknown or used state.
- Only on a positively identified Docker Desktop WSL2 engine.

**C-G01 findings (2026-12-05, SeaweedFS 4.54 in `mini` mode).** Passed: the static policy denies runtime Delete, CreateBucket, bucket policy, ACL and other buckets; a conditional create refuses the second write (412); data survives stop and start; only `127.0.0.1:<port>->8333` is published. **Not satisfied:**

- the runtime identity can Copy and ListBuckets;
- filer 8888/18888 (an unauthenticated IAM gRPC), master 9333/19333 and volume 9340/19340 listen on all container interfaces and are reachable by any peer on the `objects` network;
- the bridge network has outbound internet access, and no-telemetry egress is unproven.

The built `server`-mode container was not rechecked against these.
