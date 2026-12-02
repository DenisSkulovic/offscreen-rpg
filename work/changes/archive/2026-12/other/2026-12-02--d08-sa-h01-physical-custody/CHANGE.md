# D08-SA-H01 | Physical namespace and workload mutation custody before park/rollback effects

**Status:** SOURCE COMPLETE (focused offline gate PASS at branch head); archived before the join. Native qualification and owner acceptance NOT RUN. **Baseline:** `4be63294dafafe70c9b1f5d625d802a4dfaff7a9` on `implementation/authenticated-api-web-integration`. **Authority:** focused source-acceptance closure commissioned for finding D08-SA-H01 only (no broad review, no redesign, no successor).

**Finding:** v2 park/rollback verified the *registry-recorded* namespace UID and then scaled Deployments by name (`kubectl scale deploy <names>`), so a namespace or Deployment replaced after the last observation could be mutated, and the no-session startup rollback had no custody guard at all.

**Correction (decided):**

1. One per-attempt authoritative namespace identity (`makeD08NamespaceIdentity`) is seeded from the launch-bound UID, valid fixture metadata, the registry UID, or the first positively observed owned namespace under the held lock, and is never replaced: a different physical UID or a conflict between recorded sources refuses. Absent-with-identity, foreign, deleting and unknown reads refuse.
2. The identity is threaded into the mandatory v2 custody guard (`makeD08Custody`: fresh physical namespace read before every affected effect or write, after the unchanged registry/lease/process/exact-prior-session CAS), the park preflight and S2 barrier, and the no-session startup rollback route (fresh check immediately before the first scale).
3. Production v2 scale is `makeD08FencedScale`: fresh inventory, bound namespace UID, exactly one owned Deployment per role, then one JSON patch whose `test` operations on `/metadata/uid`, `/metadata/resourceVersion` and `/spec/replicas` make the API server reject a replaced or concurrently changed object. A name-based unconditional scale is never issued; an already-zero Deployment is a no-op. Missing, duplicate, foreign, deleting, replaced or unknown refuses.
4. Unchanged: S2 final zero and disabled-template barrier, release ordering, handoff custody, v1 behavior, injected `scaleRole` seam, no widened permission, deletion, forced release, optional-role redesign, dependency or migration.

**Lasting paths:**

- `tools/dev-environments/src/application/d08-zero-barrier.mjs` (`observeD08NamespaceIdentity`, `planOwnedDeploymentScale`)
- `tools/dev-environments/src/application/dev-lifecycle.mjs` (`makeD08NamespaceIdentity`, `makeD08FencedScale`, wiring of the four production park/rollback routes)
- `tools/dev-environments/test/d08-custody-fence.test.mjs` (new)

**Remaining limitations (not claimed):** the JSON-patch `test` preconditions are proven against an injected server model, not a live API server (native NOT RUN); the optional `agent-worker`/`api-foundation` roles keep their existing UID-fenced owners; the park custody guard now costs one bounded `get namespace` per guard call.

See [PROOF.md](PROOF.md).
