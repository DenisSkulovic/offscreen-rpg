# AUTHZ-D01 | consumer expectations from API-D01

**Author:** ChatGPT, API-D01 design lead. **Date:** 2026-12-03. **Evidence baseline:** `c645866b12d8459ee14f837e81715f9e55903532`. **Standing:** proposed consumer input, not a ratified counterpart contract or construction commission. The receiving designer owns implementation, package layout and library selection; record accepted, modified or rejected expectations with reasons in its own dossier. [API-D01](../api-app-foundation/README.md).


## What the API expects

- Explicit default-deny access decisions using the verified AuthN actor and an operation/resource context supplied by the owning capability. Do not rely on controller-level checks alone; worker and CLI callers must not bypass ownership, tenancy or resource visibility. Actor and tenant identity cannot be asserted by the browser.
- Clear outcomes for allowed, denied, unavailable/indeterminate; a resource privacy policy that determines when denial maps to 403 versus concealment 404. Define transport-independent outcomes and safe audit facts; no Nest exceptions or HTTP statuses in policy implementation. API maps results and may use a guard for coarse route-level admission only, not as the sole object-level authorization.
- Domain operations enforce authorization where the resource is read or changed, including transaction/concurrency considerations. AuthZ supplies mechanism; Campaign/Library own resource semantics. Entitlements/spend remain commerce, not generic roles. No speculative policy engine, universal ACL table or new service unless justified by real use cases.

## Integration proof

Cross-actor/tenant resource access, missing identity, revoked permission, backend failure, privacy-preserving errors and direct non-HTTP operation calls. Return actor/context contract, decision outcomes and enforcement responsibilities before feature routes are mounted. API foundation needs no AuthZ SDK, fake role or permission table before a real protected capability.
