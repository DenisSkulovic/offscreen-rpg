# DEV-D01-05 | Proof schedule

All NOT RUN at planning.

| Gate | When | Indispensable content |
| --- | --- | --- |
| R-G00 pre-commission | before commission (planner, cheap, read-only) | Recheck image index digest still resolves to the E2 record and review current upstream Redis 8.2.x security advisories/licence notice for the pinned tag; substitute nothing silently. CACHE owner confirms the `~*` key pattern (owner decision 2026-12-04) (E2 §5, M02). |
| R-G01 source | T01–T03 | Commands in TASKS; static Compose render from fixtures only; stubbed launcher; root command surface. |
| R-G02 native qualification | separate owner authority, disposable fixture checkout/project/ports | Actual image under `user: 999:999` reads ro config/ACL and writes tmpfs on Docker Desktop WSL2; effective settings (protected-mode, maxmemory/policy, persistence off, aclfile) via a fixture-only qualification ACL user that ordinary setup never generates; default user off; wrong password refused; `cache` allowed GET/SET/DEL/expiry on any key (`~*`, owner decision 2026-12-04; no key-namespace refusal), refused for CONFIG/FLUSH*/admin; probe PING only; node-redis 6.4.0 handshake against ACL; saturation/eviction at 32 MiB; outage and restart empty; existing `CACHE_TEST_REDIS_URL` suite only with a `~cache-test:*` fixture identity; `docker stats` measurement (M03). |

R-G02 is later native qualification, not a readiness prerequisite (owner decision: only C requires native feasibility before commission). Consumer binding, CACHE rename (M02) and Kind/Helm Redis remain held. M01 grammar reuse and selected-stop independence carried from E2.
