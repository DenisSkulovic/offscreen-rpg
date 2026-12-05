# AGF-05-R01 | Proof schedule

| Gate | Content |
| --- | --- |
| R01-G01 source/offline | agents, models unit, `test:proposal`, `test:generation`, `test:openrouter`, `test:agent-turn` under isolation; root typecheck; one focused impact review. |

## Receipt (2026-12-05)

R01-G01 source/offline PASS: agents 91/91 (marker accept, 9 refusal shapes, byte-limit case); models unit 120, test:proposal 26, test:generation 31, test:openrouter 15; test:agent-turn 48/48 under unshare --net/env -i with no stripping. Finding corrected after construction: adapter 3.1.0 does not send the empty part-level marker (wire-neutral); preserved natively. Residuals: reasoning models, streaming and nonempty details unsupported (typed refusal); route is shape-bound by the openrouter key. Not run: streaming, real provider, funded.
