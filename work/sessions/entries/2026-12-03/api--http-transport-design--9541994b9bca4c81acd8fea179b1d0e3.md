# API-D01 | HTTP design refinement

Date: 2026-12-03. Author: ChatGPT. Inspected main `7a82601c97f3bc381980ddfc29fe5078456c08a5`.

Owner continued design after published RUNTIME. Proposed HTTP.md: native Nest/Express pipeline, 64 KiB JSON, explicit Zod pipe, safe HTTP error mapping, native versioning and OpenAPI, no duplicate telemetry or auth implementation. Found raw auth bypass of JSON parser, Next rewrite allowlist and release Gateway legacy route mismatch, current proxy timeout/forwarding settings. Sent concrete Web/AuthN consumer inputs. No source modifications, live operations or runtime tests; design only. Installed compatibility, actual parser/proxy behavior, counterpart agreement and independent review remain open. Next design focus: deployment/cutover and proof convergence.
