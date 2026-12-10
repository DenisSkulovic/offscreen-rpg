# Repository engineering | Correction: Redis is kept and reworked, not retired

2026-12-03 Europe/Vilnius. **Supersedes decision 4** of [conventions decisions](repo--engineering-conventions-decisions--b4952cd02af4486b920c42e6eebedb6a.md) (`79cc73966`).

**Owner direction:** Redis stays. "Just because it currently isnt used, doesnt mean it wont!!! Reworking its package and infra is the next step in my grand plans." Its purpose includes shielding PostgreSQL from load ("Do you want us to flood the DB?").

**What went wrong:** the agent read the owner's general acceptance of "conventional and mainstream" recommendations as approval to retire `@offscreen/cache` and the Redis platform, based on [committee pass 04](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/reviews/foundation-renewal/pass-04.md) H-2 (no current consumer). Removing installed foundation infrastructure is a consequential owner decision and needed its own explicit question. Nothing was deleted.

**Corrected:** `stack-data.md` names Redis as a selected foundation (read shielding, rate limiting, live fan-out) and states the rework is the owner's next step. The cache rule now asks for a stated reason per cached read rather than "Redis last". `stack-server.md` no longer says unused infrastructure must go; removal is an owner decision. `persistence-and-caching.md` says "reworked, not retired". The current `@offscreen/cache` internals remain a non-reference for the rework. Pass-04's H-2 record is unchanged as a historical review finding; for Redis it is overridden by this owner direction.

Decisions 1–3 and 5–7 of the prior entry stand. Runtime NOT RUN.
