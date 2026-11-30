# Story execution | private execution custody

**Selected architecture, not implemented:** owner ratified `46ced04f1a68f4238a55e8223a0a68fdb48d0e38` on 2026-11-30. [Independent verdict](../../../work/designs/open/durable-story-execution/committee/pass-02.md). [Construction register](../../../work/changes/open/durable-story-execution/README.md).

Owns operation-to-native-Run binding, logical invocation custody, immutable terminal/body/seal/result chain and publication coordination. Does not own domain admission, actual documents or creative policy, provider/financial truth or public receipt. PostgreSQL retains private execution custody; Temporal coordinates control flow; owner publishes. No second scheduler or public ledger.

- [CONTRACT](CONTRACT.md): exact fixture identity/tuple and authority port, explicit package/host boundary.
- [SCHEMA](SCHEMA.md): three table families, constraints, transactions, locks, outbox and owner transitions.
- [RECOVERY](RECOVERY.md): bounded start reservations, observation, permanent binding/park, interruption and recovery.
- [QUALIFICATION](QUALIFICATION.md): A1–A8, J1–J4, local native target and retained limitations.

E1 is a provider-free, test-only SQL/Temporal fixture, no real D04/D02/D05/Core composition or ordinary activation. Fixture-specific codec is not the eventual agent ABI. All A1–A8 NOT RUN; J1–J4 held, existing legacy and synthetic behavior unchanged. No package runtime exists merely because this documentation is present. No commission or live/spend authority inferred.
