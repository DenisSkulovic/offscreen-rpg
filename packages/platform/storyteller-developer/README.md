# @offscreen/storyteller-developer

This private Platform workspace implements the synthetic Storyteller developer mission used by API Foundation and Agent Worker qualification. It is not the product Storyteller or a real model-provider execution path.

Private shared storyteller-developer v1 mission leaf (API Foundation E1, API-E1-01).

- `./profile` — canonical pure mission profile (definition, input limits, `parseMission`, result types). No Temporal, Node or SDK runtime imports; the Agent Core import is type-only. Moved verbatim from the Worker profile; the Worker re-exports it (T02).
- `./client` — exact-start and identity primitives, delivered by API-E1-03/04. The subpath is declared here; no root export.

**Proof standing:** source-only gate; build/typecheck/behavior NOT RUN here. Joined proof is owned by API-E1-08 PROOF.
