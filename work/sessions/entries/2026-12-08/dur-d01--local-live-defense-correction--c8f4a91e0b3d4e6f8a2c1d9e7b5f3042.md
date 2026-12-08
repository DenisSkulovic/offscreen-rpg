# DUR-D01 | Local live focused defense correction (2026-12-08)

**Owner direction:** correct the existing local paid activation candidate in place on the owned checkout (Cursor local documentation edit, not ChatGPT Python handoff); accelerated construction once material invariants are settled; do not reconsider architecture in this bounded scope.

**Repository:** `DenisSkulovic/offscreen-rpg`, `main` `3cae39dfcc26b7eb47797320cca05752842e8409`. Prior candidate reviewed at `a2792b60217f3c5621f8bc0de3bb06638d70d661`.

**Focused defense findings incorporated:**

- **LL-H01** — distinguish local sponsorship eligibility, account allowance and explicit single-use spending permission; extend private-file local configuration with immutable permission UUID, exact actor/account/lane/route digest, mission kind (diagnostic / generated Begin / continuation), selection digest from existing quote semantics, phase maxima, fixed UTC expiry; nullable `livePermissionId` / `livePermissionDigest` / `liveMissionKey` on Usage operations; finance-lock consumption rules; automatic opening parent authority from launch receipt only; restrictions scoped to local paid qualification.
- **LL-H02** — widen live `priceDigest` to complete financial configuration digest; optional `priceDigest` on `routeApprovalSchema`; live lane requires digest equality through T0–T2; never self-approving digest.

**Landed source acknowledged (acceptance/qualification still outstanding per Change receipts):** DEV-LIVE-01 `6afc974854`, LIVE-WIRE-01 `bcf538859`, LIVE-SETTLE-01 `30065de17`.

**Artifact:** [LOCAL-LIVE-CANDIDATE.md](../../../designs/open/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) corrected; standing explicitly not defended or ratified as a whole.

**Scoped follow-on (same assignment):** provider-free receipt discriminator using `packages/ai/models/test/integration/*` infrastructure; no live requests or production behavior changes.

**Excluded:** production implementation of lane/permission successor, paid calls, redesign.