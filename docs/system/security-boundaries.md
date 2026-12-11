# Security boundaries

**Type:** system requirements. **Owns:** the trust boundaries, how untrusted input and model output are handled, how secrets and credentials are held, the separation of development-only capabilities from release, and the integrity of third-party code. **Does not own:** who is acting and what they may access ([identity and access](identity-and-access.md)), personal data and redaction ([privacy and data lifecycle](privacy-and-data-lifecycle.md)), reproducible builds ([engineering environment](engineering-environment.md)), or one unit's own credential and policy layout (that unit's requirements).

## Purpose

Every boundary where data, code or authority crosses from a less trusted side to a more trusted one must be held, so that a browser, a model, a compromised process or a leaked log cannot reach the assets in the [threat model](../architecture/threat-model.md): accounts, private stories, money, operator powers and secrets.

## Required behavior

### Trust boundaries

- Everything from the browser is untrusted until a session has been resolved and the owning operation has authorized the action ([identity and access](identity-and-access.md#authorization)).
- Model output is untrusted. It is a proposal, never an effect: the model acts only through tools whose effects the owning operation validates and authorizes ([role and authority](../product/storyteller/role-and-authority.md#invariants)).
- Input is validated at runtime at every untrusted boundary: HTTP requests, durable-execution inputs, model output and stored versioned data. Type declarations are not validation.
- Internal service endpoints are never reachable through the public API, and a forged service credential is refused.
- Routing identities of durable execution, such as an execution partition or work queue name, are not authentication.
- Error responses carry only stable, sanitized codes and bounded safe fields, never a raw library, database or provider error, the input, or private metadata.

### Model tools and agent execution

- A task identifier, an execution input or a model response is never a permission grant. Unknown tools and invalid inputs are refused before dispatch.
- The tools a model may call come from a trusted definition. A model's request cannot widen it, and bindings may narrow the definition but never widen it.
- Durable execution verifies, before any tool binds for a step, that the tools composed from trusted code match the composition admitted for the task. A changed tool, descriptor, terminal, skill set or policy is refused.
- A writing skill grants no authority when activated, and no skill runs scripts ([library and workbench](../product/storyteller/library-and-workbench.md#invariants)).
- Terminal output is validated by the consumer. Denied, unfinished, failed or over-limit work never becomes success because the model produced text.
- A consumer that gives a model real effects owns, for those effects, their authorization, non-amplification, revocation, idempotency and handling of uncertain outcomes. A model never commits authoritative facts on its own.

### Secrets and credentials

- Server code and secrets never reach the browser. The Web application holds no database, authentication or storage credentials.
- Durable execution state never holds secrets, provider clients or resource handles.
- Each process receives only the secrets of its own role, from its own role configuration. Ambient environment cannot inject configuration into a supported application entrypoint.
- Schema changes and the running application use separate least-privilege identities. The running application never holds owner or migration credentials, and nothing falls back to them when its own credential fails.
- Each store holding execution history uses its own least-privilege identity, isolated from other stores.
- Each workload that uses object storage receives a credential scoped to its own bucket. No administrative storage credential reaches a workload.
- A privileged database mechanism, where one is needed, exposes narrow typed operations only: never generic queries, wider write authority or a route to escalate privilege.
- Secrets and connection strings never appear in source, tracked configuration, command arguments, logs, reports, receipts or any output mode of an operator command.

### Development and release separation

- Developer story inspection exists only in development deployments. Release builds and artifacts exclude it, and services refuse to start with inspection configured in any other deployment. A release has no raw diagnostic access to stories ([identity and access](identity-and-access.md#operator-and-developer-access)).
- In development, the Web server never forwards credentials or request bodies to an API listener whose identity it has not verified. Distinct local ports do not isolate confidentiality, so concurrent checkouts use distinct cookie names and browser profiles.
- Development observability requires a login for every interface, with no anonymous access or sign-up, per-checkout credentials in private files, loopback-only ingress and no external egress from the trace store. Its release instance, the backend of the local Kind environment, also accepts telemetry from that cluster's Docker network and nothing else. It protects against nothing beyond the local operator: hostile users on the same host are out of scope.
- Production data is reached only read-only for diagnosis. Application writes and schema changes never use production credentials, local tooling never targets an arbitrary remote database, and production-like data is used locally only as a sanitized snapshot.

### Third-party code

- Third-party code enters only at exact declared versions, resolved once for the whole repository and installed unchanged from that resolution in automated and release builds. The toolchain versions are pinned.

## Invariants

- **No authority from content.** No text in a prompt, a Library document, a skill or model output changes what is authorized, spent or disclosed.
- **Least secret per process.** A compromise of one process exposes only the secrets its role needs.
- **Fail closed at the boundary.** A boundary that cannot verify its input, its peer or its credential refuses; it never proceeds on a weaker check.

## Not required

- Managed secret storage (a cloud secret store or External Secrets) and DNS: the release definition consumes Kubernetes Secrets created per environment ([release definition](../../infra/kubernetes/REQUIREMENTS.md)). TLS termination and network policy are release requirements there.

> **Needs clarification:** standing release gates before production exposure are an open question in [compatibility and delivery](compatibility-and-delivery.md#not-required).
