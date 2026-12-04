# API-D01 | Runtime design refinement

**Owner direction:** Continue API design after discussion of shared bootstrap, health and lifecycle.

**Proposed:** No shared process-runtime package now. Share operational semantics and resource/observability mechanisms; each app owns native lifecycle. API R1 chooses explicit bootstrap custody, native Nest close under one signal owner, DB outage readiness rather than startup death, existing API health paths plus startup, bounded drain, dev/release probe and compile-watch reconciliation. Preserve existing authentication until coordinated cutover.

**Evidence:** Remote main `7c187e132ac4c709a99e9bfee6f9848391c2c7b4` inspected; current DB probe default 5s exceeds 2s chart readiness timeout; current API compile-watch TERM allowance 10s would preempt proposed 25s deadline. [Runtime design](../../../designs/archive/api-app-foundation/RUNTIME.md). No source modifications or runtime tests; local dirty paths unobserved.

**Next:** Review R1 design and exact installed framework behavior/active caller mapping; then HTTP transport design. OBS and AUTHN remain separate.
