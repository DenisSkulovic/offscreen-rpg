# OBS-01 | proof

Source checks and a short lifecycle run have passed ([built result](#built-result-2026-12-09)); the other witnesses below are NOT RUN. Pass 03 supports architecture, not Docker integration. Prior loopback process specimen is not proof of Docker egress or resource headroom. Before source acceptance, focused config/render/launcher tests, syntax, inspect exact diff and dependencies. Before local operation, owned disposable project: both image digests, exact container/user/mount/port/caps/network/limits for both members, from Phoenix no host, internet, external DNS (name or raw UDP) bridge gateway address or default route with a control container proving each probe can succeed, the proxy port refusing to relay (`CONNECT` and absolute-URI requests are answered by Phoenix itself), explicit auth and login, anonymous protected API and OTLP both denied, native system API key created through Phoenix UI and accepted by a synthetic-only emitter, no external server egress and controlled browser negative, native retention policy created/read back and expiry demonstrated (with a shortened sweep schedule; the default sweep is weekly), finite disk saturation/cleanup, bounded health, no secrets in output, native stop/restart removes only owned ephemeral state. Record actual memory/disk/headroom, positive readback and failed witness. The 2026-12-09 disposable probe in [SOURCE-MAP](SOURCE-MAP.md#bound-image) covered topology, egress and relay for the design; it is not proof of this Change's source. If cap exhausts or Docker network cannot provide both host reachability and egress refusal, stop only owned service; return precise contradiction. No actual product ingress, paid or protected-content operation. Joint OBS-06 reuses rather than repeats completed witnesses. No broad Grafana proof rerun.

## Built result 2026-12-09

After the [built-result review](BUILT-REVIEW.md) corrections. `bash -n` on both launcher scripts; `node --test` on the launcher, config and compose files: 126 tests, 125 pass, 0 fail, 1 skipped (mocked Docker). Prettier clean on `phoenix-ownership.mjs`; ESLint NOT RUN.

Real containers, disposable copy of the branch with its own project and port, removed afterwards: `ps` and `stop` with no pair; `up`, `ps`, `restart`, `stop`, `up` after `stop`; a created, never-started pair accepted; an extra container on either network (running, or only created) refused as `network-holder` by `ps`, and `stop` refused with the running one. The pair passes the memory, tmpfs, user, capability and network ID checks.

- The first native `up` was refused: the inspect template named keys Docker leaves out. Fixed; the mocks cannot catch this class.
- One `stop` after that fix stopped the pair and then refused its own follow-up inspection with `docker-command`. Six later stops through the launcher, three of them after `restart`, succeeded. Cause unknown; it fails closed.

NOT RUN: `logs`, egress and relay probes on this source, login, API key, ingest, retention expiry, saturation, browser.

Corrected: H01 (network IDs, endpoint holders and hardening in `phoenix-ownership.mjs`), H02 (both members checked after `up`, `restart` and `stop`; bounded version probe and Docker commands), M01 (verifier out of the shell string; one context check). M02 and M03 are recorded in the runbook. [Confirmed](BUILT-CONFIRMATION.md).

## Integration 2026-12-09

Merged with the target holding OBS-02 and current main, without conflicts. On the merged tree: `bash -n`; launcher, config and compose tests 126, 125 pass, 1 skipped; ESLint reports one unused constant that main already has; the three files this Change had left unformatted are formatted. Footprint against the target: code and config +854/-18, tests +872/-7, docs +54. TEMPORAL-OPS-01 is not joined: when it joins it keeps both additions to the `arity` usage line in `dev-actions.sh`.
