# Runtime coordination | API-D01 input

**Author:** ChatGPT, API-D01 design lead. **Date:** 2026-12-03. **Standing:** proposed counterpart input; no construction or ratification. **Baseline:** `7c187e132ac4c709a99e9bfee6f9848391c2c7b4`. See [API runtime candidate](../api-app-foundation/RUNTIME.md).

- Share operational semantics, not an application runtime engine: local liveness, initialized startup, readiness depends on selected required resources and admission state, immediate unready on drain, no secrets. Each app owns native framework lifecycle and exact endpoint paths. API retains `/api/health/*`; worker `*z` names remain its own binding direction. A uniform path migration is not required now.
- Use OBS-D01 for reusable diagnostics, context and flush; resource owners supply their own connectivity/close primitives. No new process-runtime package until concrete native gaps and two real consumers are proven.
- Own one signal path per process; reconcile actual child supervisor and Kubernetes grace with full shutdown deadline, distinguish forced exit from successful drain. Do not assume HTTP listener closure proves completed business effects.
- API R1 proposes 25s process deadline, 30s release/45s dev grace, API compile-watch TERM allowance 30s and post-kill 5s. Do not copy these values blindly to other apps. Preserve your own native behavior and deployment constraints. Record acceptance or alternative with reason.
