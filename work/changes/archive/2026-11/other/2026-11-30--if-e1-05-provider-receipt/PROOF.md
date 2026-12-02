# IF-E1-05 | assigned proof

T04 fake transport and receipt tests ran before join. Actual SQL exclusive claim and receipt atomicity remain IF-E1-10 and IF-E1-16. External GET is not exposed. No provider or live network.

Evidence at source `98819df80`: `pnpm --filter @offscreen/inference test` 73/73 PASS. The new cases cover the 1 microusd ceiling, duplicate keys, a conflicting generation id, known-invalid content, and one fake POST. Real HTTP was not started.
