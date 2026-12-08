# OBS-01 | proof

Source checks and a short lifecycle run have passed ([built result](#built-result-2026-12-09)); the other witnesses below are NOT RUN. Pass 03 supports architecture, not Docker integration. Prior loopback process specimen is not proof of Docker egress or resource headroom. Before source acceptance, focused config/render/launcher tests, syntax, inspect exact diff and dependencies. Before local operation, owned disposable project: both image digests, exact container/user/mount/port/caps/network/limits for both members, from Phoenix no host, internet, external DNS (name or raw UDP) bridge gateway address or default route with a control container proving each probe can succeed, the proxy port refusing to relay (`CONNECT` and absolute-URI requests are answered by Phoenix itself), explicit auth and login, anonymous protected API and OTLP both denied, native system API key created through Phoenix UI and accepted by a synthetic-only emitter, no external server egress and controlled browser negative, native retention policy created/read back and expiry demonstrated (with a shortened sweep schedule; the default sweep is weekly), finite disk saturation/cleanup, bounded health, no secrets in output, native stop/restart removes only owned ephemeral state. Record actual memory/disk/headroom, positive readback and failed witness. The 2026-12-09 disposable probe in [SOURCE-MAP](SOURCE-MAP.md#bound-image) covered topology, egress and relay for the design; it is not proof of this Change's source. If cap exhausts or Docker network cannot provide both host reachability and egress refusal, stop only owned service; return precise contradiction. No actual product ingress, paid or protected-content operation. Joint OBS-06 reuses rather than repeats completed witnesses. No broad Grafana proof rerun.

## Built result 2026-12-09

`bash -n` on both launcher scripts; `node --test` on the launcher, config and compose files: 121 tests, 120 pass, 0 fail (mocked Docker).

Real containers, disposable copy of the branch with its own project and port, removed afterwards: the first `up` failed because `phoenix-haproxy.cfg` lacked a final newline (fixed, now tested). After the fix `up`, `ps`, `restart`, `stop`, `ps` and `up` after `stop` succeeded; the ownership check accepted the real container and network metadata; `/arize_phoenix_version` 200 and anonymous `/v1/projects` 401. NOT RUN: `logs`, egress and relay probes on this source, login, API key, ingest, retention expiry, saturation, browser, refusal against real foreign resources.

**For the independent review, necessity and readability:**

- The launcher grew by about 260 lines, about 110 of them JavaScript inside a shell string (`PHOENIX_VERIFY_JS`), beside the existing `VERIFY_JS`.
- `phoenix_state` repeats the Docker context check of `resource_state`.
- Total source and test additions are above the estimate in [CHANGE](CHANGE.md).

**Join note:** TEMPORAL-OPS-01 edits the same `arity` usage line in `dev-actions.sh`; whoever joins second keeps both additions.
