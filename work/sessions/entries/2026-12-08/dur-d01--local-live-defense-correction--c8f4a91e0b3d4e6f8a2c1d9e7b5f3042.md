# DUR-D01 | Local live focused defense correction (2026-12-08)

**Owner direction:** correct the existing local paid activation candidate in place on the owned checkout (Cursor local documentation edit, not ChatGPT Python handoff); accelerated construction once material invariants are settled; do not reconsider architecture in this bounded scope.

**Repository:** `DenisSkulovic/offscreen-rpg`, `main` `3cae39dfcc26b7eb47797320cca05752842e8409`. Prior candidate reviewed at `a2792b60217f3c5621f8bc0de3bb06638d70d661`.

**Focused defense findings incorporated:**

- **LL-H01** — distinguish local sponsorship eligibility, account allowance and explicit single-use spending permission; extend private-file local configuration with immutable permission UUID, exact actor/account/lane/route digest, mission kind (diagnostic / generated Begin / continuation), selection digest from existing quote semantics, phase maxima, fixed UTC expiry; nullable `livePermissionId` / `livePermissionDigest` / `liveMissionKey` on Usage operations; finance-lock consumption rules; automatic opening parent authority from launch receipt only; restrictions scoped to local paid qualification.
- **LL-H02** — widen live `priceDigest` to complete financial configuration digest; optional `priceDigest` on `routeApprovalSchema`; live lane requires digest equality through T0–T2; never self-approving digest.

**Landed source acknowledged (acceptance/qualification still outstanding per Change receipts):** DEV-LIVE-01 `6afc974854`, LIVE-WIRE-01 `bcf538859`, LIVE-SETTLE-01 `30065de17`.

**Artifact:** [LOCAL-LIVE-CANDIDATE.md](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--first-playable/durable-agent-execution/LOCAL-LIVE-CANDIDATE.md) corrected; standing explicitly not defended or ratified as a whole.

**Scoped follow-on (same assignment):** provider-free receipt discriminator using `packages/ai/models/test/integration/*` infrastructure; no live requests or production behavior changes.

**Excluded:** production implementation of lane/permission successor, paid calls, redesign.

**T02 provider-free discriminator (Node v24.19.0, `unshare --net` + `env -i`, ephemeral integration script not retained):**

| Question                                                      | Provider-free result                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `max_price` prompt 0.15 / completion 0.60 with pinned routing | PASS — serialized on wire `provider.max_price` alongside `only`, `allow_fallbacks`, `require_parameters`, `data_collection`, `zdr`                                                                                                                                                         |
| `max_price.request: 0`                                        | PASS — no adapter-specific field; plain `request: 0` in `provider.max_price`                                                                                                                                                                                                               |
| Effect id to callback                                         | Header `x-generation-id` first; if stream includes chunk `id`, middleware reports `response-metadata` id second                                                                                                                                                                            |
| Conflicting header vs metadata ids                            | **No detection** — both `header-id` and `fixture-gen-1` delivered to `onEffectId` on streaming path                                                                                                                                                                                        |
| Raw cost and tokens                                           | `result.usage.raw.cost`; `providerMetadata.openrouter.usage.cost`; tokens via `raw.prompt_tokens` / `completion_tokens`; mapped cost lexeme `String(number)` → `'0.000123'`                                                                                                                |
| Usage edge cases                                              | Truncated stream without usage chunk → mapped `cost`/`quantity` **absent**; malformed cost → **unresolved**; bare SDK `totalTokens: 0` without raw → **absent** (per `native-mapping.ts`; explicit provider zero in raw is **known 0** — covered by existing `openrouter-adapter.test.ts`) |
| JSON.parse reviver `context.source` for decimals              | PASS — lexeme `0.000123450` preserved on `total_cost`                                                                                                                                                                                                                                      |

Commands run: `pnpm --filter @offscreen/models build`; ephemeral `node --test test/integration/local-live-discriminator.test.ts` (6/6 PASS); `pnpm test:step-invoker` equivalent (16/16 PASS); `openrouter-adapter.test.ts` via same isolation (15/15 PASS). **Requires live supplier (NOT RUN):** generation metadata finality, account-specific routing enforcement, real charged decimal on production metadata endpoint.
