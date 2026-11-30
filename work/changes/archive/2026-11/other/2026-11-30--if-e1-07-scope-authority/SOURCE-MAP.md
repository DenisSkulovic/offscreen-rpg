# IF-E1-07 | source map

Verified `e4d5f24bf6ad45602f053cf72a20d4af676d3efc` via unchanged executable snapshot `f0f842241e1787b22faf89bf257f5e42325e9d83`; local working trees unobserved.

`packages/story-engine/src/storyteller/dispatch-authority-policy.ts` exact row schemas, `load-current-dispatch-authority.ts` legacy domain lookup (do not reuse); `packages/story-engine/src/storyteller/usage-policy-resolution.ts` forwarded by 01; `packages/story-engine/src/storyteller/window-accounting.ts` legacy timestamp mismatch; `packages/story-persistence/src/storyteller/policy.ts`; managed DB `transaction` interface. [CUSTODY-CONSTRUCTION §1–2](../../../../open/inference-foundation/CUSTODY-CONSTRUCTION.md).

IR-H01: [OPERATOR-QUALIFICATION-CONSTRUCTION §§1.1–1.2](../../../../open/inference-foundation/OPERATOR-QUALIFICATION-CONSTRUCTION.md#12-transaction-entry-target-and-role-enforcement-ir-h01-if-e1-07t02-owns) controls the exact OID/role/catalog/column/method ABI. 07 T02 storage.ts, contracts.ts; T03 authority.ts; 15 target.ts/operator.ts use it. Existing PostgreSQL privilege proof belongs to 16.
