# Wave VIII | Agent Observability E1 | Focused confirmation of pass 02

**Verdict: DEFENDED for Boundary A.** W8-OBS-H01 and W8-OBS-E01 are closed. No unresolved Critical or High finding remains in Boundary A. Boundary A is released for owner ratification and implementation planning. Boundary B stays required and planner-blocked. This verdict ratifies and commissions nothing.

## Identity

- Date: 2026-12-08. Role: independent design reviewer. This context wrote neither the candidate, its correction nor the `obs-native-1` specimen. Earlier in the same session it read §8 at `e089913eb` during a read-only inventory of an existing Storyteller run (§8.5); it used no finding from that work here.
- Repository `DenisSkulovic/offscreen-rpg`, branch `main`.
- Candidate: `9656b0aac845bf79fa0f090494120c2b4225ed19`, published `main` when the review began. Dossier `work/designs/open/campaign/WRITER-QUALITY-EVALUATION.md` §8, blob `7acdf03de6046efe35d37ac20402bebd9325f894`.
- `main` moved to `86e9ec1f4` during the review (Node types and lockfile only; dossier blob unchanged). This verdict is bound to `9656b0aac`.
- Original candidate: `22d961bc2bf063ba2ebc76604f899b82e3a22fab` ([pass 02](design-review-02.md)).
- Scope: only H01, E01 and the ownership of M01–M04 and L01. Architecture selection, the evaluation laboratory and Boundary B were not reopened.

## W8-OBS-H01 | CLOSED at design level

§8.2–8.4 and §8.6 now decide the seam pass 02 left open.

| Required                                   | Selected in the candidate                                                                                                                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two mutually exclusive compositions        | The ordinary launch, including `MODELS_TRANSPORT=scripted`, can enable only the metadata tracer. The fixture entry is separate from application startup, with its own inputs, state, Phoenix store and key, no provider credentials and no egress. No request, transport, project name or flag switches content on. |
| Closed admission before the queue          | A drop-only check in front of a standard `BatchSpanProcessor`. Fixed names and kinds, enumerated keys, bounded typed values; no events, links or free text. Anything unknown drops the whole span.                                                                                                                  |
| Native producer qualification              | An AI SDK or Temporal producer is registered in ordinary mode only after its whole emitted surface is shown safe at source. Until then AI SDK registration is absent and domain-owned spans are used.                                                                                                               |
| Fail closed for capture, open for the game | Mixed or foreign configuration refuses telemetry; export or policy failure loses telemetry and never retries a provider call, blocks settlement or changes gameplay.                                                                                                                                                |

The specimen shows why each rule is needed: status descriptions carried free error text (`wire captured`, `transport refused: permit`); a provider-supplied tool-call ID was exported; one LLM span carried every fixture string across both the `gen_ai.*` and OpenInference namespaces; Temporal workflow spans routed to the general pipeline carried `memo` and `searchAttributes` keys.

The sentinel proof in §8.6 is construction qualification. It has not run, and design defense does not require it.

## W8-OBS-E01 | CLOSED

The original specimen at `/home/dskul/offscreen-eval-specimens/obs-native-1/` was read directly: receipt, scripts, application source, both lockfiles, JSON span and failure witnesses, the browser network log and screenshots. It holds no hash manifest, so the reviewer hashed what was inspected:

- `RECEIPT.md` `9aa9f64b31f5b4588c886c00053ca44873e32e6f2f7eba3c3d5d8e23cf2562b9`
- `package-lock.json` `1e9a60dfd42be1198bc252a15eca354827fd2e36932625bc617341625db1c275`
- `requirements.lock` `84216ad13f29f832fff0e191dcac3aa72f7e0768b76834b6cfb2aef289156453`
- `evidence/run1/main.json` `bf4a7b8605c97641c334cf0f084d0877d6440ca93e8ef96cb1c3dcc19feffba3`
- `app/instrumentation.mjs` `8d483458f393dd74b0388cfffed596025b50b5a811b6d46cd2d31a6c13bee71d`
- Sorted `sha256sum` listing of all 51 files: `7e547352598e55590705ab874de44d3edc147df8a63607209c9f6b5c9396eac0`

**Pins and baseline.** The lockfiles resolve the versions §8.2 names, and `@ai-sdk/otel@1.0.183` depends on exactly `ai@7.0.183`. Between specimen baseline `e534f856e` and the candidate, `src` of Models, Worker and Observability is unchanged; `ai`, OpenTelemetry trace SDK and Temporal pins are unchanged.

| Claim                                                                       | Retained witness                        | Result                                                                                                      |
| --------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Low-memory `invokeStepOnModel` reaches Phoenix as AGENT > CHAIN > LLM       | `main.json`, screenshots                | Confirmed; result and pull order identical to untraced, one `doStream`, SDK request retention absent        |
| Separate unregistered provider keeps AI content out of the general pipeline | `main.json`                             | Confirmed for traces; one content-free duration metric reaches the global meter                             |
| `prepareWire` emits a false generation unless suppressed                    | `main.json`                             | Confirmed: three ERROR spans, then zero with `suppressTracing`, same 887 bytes, no sends                    |
| Refused permit still emits spans                                            | `permit-refused.json`                   | Confirmed, zero sends                                                                                       |
| Cancellation and provider error                                             | `main.json`, `abort-compare.json`       | Confirmed: cancelled spans read `OK`; error spans have no message; traced and untraced behavior identical   |
| Refused and hung exporter                                                   | `failure-*.json`                        | Confirmed: 600/600 calls succeed, `forceFlush` rejects, no unhandled rejection; `AlwaysOnSampler` is needed |
| Temporal 1.24.0 propagation                                                 | `temporal-*.json`, screenshots          | Confirmed: one connected tree on the agent provider; missing parents when routed to general                 |
| Auth, token roll-up, output size, deletion residue                          | `auth.json`, `caps.json`, `delete.json` | Confirmed                                                                                                   |

**Saturation.** No retained file witnesses `677/1800`. The reviewer ran one provider-free, in-memory discriminator with the repository's installed `@opentelemetry/sdk-trace-base@2.12.1` (queue 512, batch 128, 1,800 spans ended in a burst, exporter acknowledging after 20 ms): 640 exported, 1,160 lost, no message at `WARN`, `maxQueueSize reached, dropping spans` only at `DEBUG`. This confirms silent loss. It does not reproduce the specimen's count.

**Figures with no retained witness**, to be treated as reported only:

- `677/1800` spans ingested.
- Phoenix 418–475 MB, start time, database size and the 1.73 GB full-run peak. The scripts print them to stdout. Client peak memory is retained.
- No external requests from Phoenix pages, and no non-loopback attempt by the server (no `netlog-server.txt` was retained). The sandbox script does define a loopback-only network namespace.
- Sentinel remaining after a clean stop and removed by `VACUUM`. Residue while the server was up is retained. This concerns Boundary B.

None of these is indispensable to Boundary A: §8 already calls the resource numbers proposals, promises no lossless trace and requires egress and resource qualification.

**Other limits of the specimen.** `run.sh` writes to directory names that differ from the retained ones and was not re-run. In `temporal-agent-trace.png` the right-hand pane shows a span from another project, because `ui.mjs` selects a hard-coded span ID; the tree is still valid and `temporal-agent-span.png` shows the matching TOOL span. Not exercised: real provider, reasoning text, retry, replay, prebuilt workflow bundle, general telemetry disabled, product durable path.

## Deferred findings

M01–M04 and L01 keep their IDs, severity and owners; §8.6 names them. The named files exist but do not yet record these items, so the transfer is still owed by the Changes that touch them, before the dossier is retired. None blocks.

| ID         | Owner                                                                                                   | Added by this pass                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| W8-OBS-M01 | `packages/foundation/observability/README.md`, `docs/guides/development-observability.md`; OBS-01/02/06 | Queue overflow is invisible at `WARN`, and the admission check cannot see it. Drop diagnostics need their own source.            |
| W8-OBS-M02 | `apps/worker/README.md` and execution owner; OBS-03                                                     | Dropping a native parent span orphans its children. Expect this where a Temporal producer is omitted, and label it.              |
| W8-OBS-M03 | `infra/development/README.md`, `scripts/dev-actions.sh`; OBS-01                                         | None.                                                                                                                            |
| W8-OBS-M04 | Models and Story Play READMEs; OBS-03/06                                                                | A span check does not cover metrics. A producer that emits metrics needs them qualified too, including provider-supplied labels. |
| W8-OBS-L01 | Owner README and packet                                                                                 | None.                                                                                                                            |

## Closure

Analysis complete; verdict persisted here. Passes 01 and 02 are unchanged. The standing lines in the dossier still describe H01 and E01 as open: the designer or custodian updates them to cite this verdict. Owner ratification, planning commission and implementation remain separate. No product source changed, no paid call, no private content.
