# D08-E1-12 | assigned proof

**State:** NOT RUN. [Native construction and exact authorization/run contract](../NATIVE-PLANNING.md#p2-native-harness-source-route-12). Source gate only: build dependencies when needed with `pnpm exec turbo run build --filter=@offscreen/api-integration^...`; `pnpm --filter @offscreen/api-integration build`; `node --test tools/api-integration/scripts/d08-native-owner.test.mjs tools/api-integration/scripts/d08-native-browser.test.mjs tools/api-integration/scripts/d08-native.test.mjs`. Parent compiles once and runs assigned offline subsets. Do not execute native command during source construction.

| Card | Required discriminator |
| --- | --- |
| T01 | Exact owner and private receipt, source frame/hash, capacity/foreign/unknown refusal before effect. |
| T02 | Compiled standalone helper, exact scoped IDs/cookies, no served plugin, bounded one-client fault, no arbitrary SQL/target. |
| T03 | Actual future native proof route, source fake controls distinguish unobserved RSC from true no-disclosure. |
| T04 | Mock complete orchestration with actual owner ABI, partial/unknown cleanup retained, actual native source not invoked. |

Separately authorized native entrypoint `OFFSCREEN_D08_QUALIFICATION_FILE=/absolute/owner-private/plan.json pnpm --filter @offscreen/api-integration test:d08-native` only under P2 authority. Actual A4 and A5 require all assigned observed cases, real native session/DB/browser/SSR/slot generation and shutdown evidence. Unobserved C2/partial rollout/borrower/cleanup is not PASS. Retain exact SHA, versions, case outcomes and scoped cleanup receipts; no raw credential/SQL/log dump. No native permission or adoption inferred.
