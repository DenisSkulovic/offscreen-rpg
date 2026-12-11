# OBS-01 | readiness review 2026-12-09

**Current verdict: READY** (OBS01-H1 closed by the focused confirmation below). Not a commission for the remaining tasks.

## Focused confirmation 2026-12-09

A fresh reviewer checked only OBS01-H1, at `af9ba3e8e`, and found it **CLOSED** with no new Critical or High. Its own disposable build of T01 on Docker Desktop 29.9.3: version 22.1.0 on loopback only, anonymous read and ingest 401; from Phoenix no name resolution, internet, raw DNS, host or Docker VM listener, or default route, while a control container reached them; `CONNECT` and absolute-URI requests got Phoenix's 404, and the same probe against a deliberate forward proxy relayed; isolation held after restart, stop/up and down/up. NOT RUN: Change source, login, API key, accepted ingest, browser, expiry, saturation, daemon restart.

Its two Medium points are now in the cards: the `internal: true`-only fallback is removed (the Docker VM stayed reachable at the bridge gateway), and T03's ownership check covers the isolated gateway option, privilege, capabilities and forwarding.

## Original review

**Verdict: PLANNER-BLOCKED** (OBS01-H1). T02 is separately eligible. Not a commission. Reviewed packet at `b14adaf63` on main `340b10e3ab932e94dba4aca1bef8eb4c26576991`; reviewer did not author it (reviewer also wrote design pass 03). Evidence and limits: [SOURCE-MAP](SOURCE-MAP.md#bound-image).

| Gate              | Result                    | Evidence                                                                                                                 |
| ----------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| G0 authority      | PASS                      | Boundary A ratified; no commission                                                                                       |
| G1 source         | PASS                      | `setupService`, `otherOptionalPorts`, `compose_service`, `resource_state`, `VERIFY_JS`, service case, `compose.test.mjs` |
| G2 decisions      | FAIL                      | OBS01-H1                                                                                                                 |
| G3 task dry-run   | T02 PASS; T01, T03 FAIL   | T01 as written yields an unreachable service                                                                             |
| G4 first dispatch | T02 only                  |                                                                                                                          |
| G5 isolation      | PASS with named collision | TEMPORAL-OPS-01 unjoined edits to `dev.sh`, `dev-actions.sh` (T03)                                                       |
| G6 proof          | PASS                      | static tests per card; native witnesses owned by PROOF                                                                   |
| G7 cost, closure  | PASS                      | three cards, one parent, no new framework                                                                                |

## High

**OBS01-H1 | the selected network cannot publish the service.** T01 requires an internal-only network and a `127.0.0.1` host port; T03 probes that port; the outcome is a local UI. Docker publishes nothing for an internal-only network. Turning off masquerade restores the port but leaves egress open, which §8.4 forbids.

Correction (planner): keep Phoenix on the internal network and add one small forwarder container that publishes the loopback port; name its maintained, digest-pinned image; update T01 ("one service"), T03 ownership checks (two containers, two networks) and PROOF. §8.4 says "single owned optional service", so the owner should be told. Dropping network-level egress refusal instead would be a simplification that needs owner approval.

## Deferred

| ID       | Severity | Finding                                                                                                           | Owner, trigger     |
| -------- | -------- | ----------------------------------------------------------------------------------------------------------------- | ------------------ |
| OBS01-M1 | Medium   | Retention sweeps weekly, so data can outlive 7 days (up to about 14); the expiry witness needs a shorter schedule | OBS-01 T03 runbook |
| OBS01-L1 | Low      | gRPC listens inside the container; forward and publish 6006 only                                                  | OBS-01 T01         |
