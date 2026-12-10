# MONO-D01-08 | Owner accepts native affected selection

**Owner direction (2026-12-07):** option A approved. Accept native Turbo Git-selection semantics, retire the bespoke conservative fallback, and use proportionate global task inputs instead of reproducing the old path classification. Main integration is explicitly not authorized.

**Done:** `turbo.json` `globalDependencies` reduced to six toolchain inputs (`642f38d0a`); design §6.4, ENGINEERING, the deployment guidance and the archived MONO-08 packet state the current rule ([proof](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-07--mono-d01-08-native-affected/VERIFICATION.md)).

**Found:** the `base.json` entry is redundant on Turbo 2.10.13; removing it still re-hashes all 63 tasks. It is kept as specified; removing it is an open suggestion, not adopted.

**Not run:** CI, full `typecheck`, `test` and `format:check` on the refreshed tree.

**Next:** independent review of the published `implementation/monorepo-engineering`, then a separate owner decision on main. MONO-07 stays isolated and will conflict with this target in ENGINEERING.
