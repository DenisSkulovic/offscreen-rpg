# IF-E1-03 | assigned proof

Local build and `route.test.mjs` ran before join. No provider endpoint query.

Evidence at source `5e0390c5396cfbd78f1eeffb3556959c4170a938`: `pnpm --filter @offscreen/inference test` 17/17 PASS. Direct envelope microusd is 19815 and the read envelope is 39630. A 19814 allowance, a serialized cap of 32767, expired observations, missing flags, a second or private variant, price and route mismatches, and an exact physical-endpoint demand are refused. The test performs no fetch and reads no credential.

Real route, account, fee, credit, privacy and exact eligibility verification remain held activation gates. The source descriptor is not an externally enforceable endpoint attestation.
