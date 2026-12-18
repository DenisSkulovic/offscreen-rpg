# SPR-04 T05 progress (development inspection)

Branch `change/spr-04-t05`; code in `packages/domain/story-play/src/renewal/inspection/`.

## Built
- `createInspection(config)`: null outside development; otherwise `listSteps` and `preview`. `discloser` (disclose.ts) checks allowlist, the story's opt-in (`story_setting.inspect`) and current read access (`mayRead`), then audits through `config.audit` and writes `story_inspection_audit`; any denial, error or audit failure is `not_found`. Every preview batch asks again.
- `readSteps` (steps.ts): steps, attempts, model calls (input and output text), tool calls, published paths and the settled expense, workspace revisions.
- `createPreviewHub` (in-process queue per attempt, drops oldest beyond 256 pieces), `bestEffort`, `ActivityDiagnostic`, `PreviewSink`, `DiagnosticSink` (sinks.ts).
- Harness: `diagnostics`, `previewFails`, `diagnosticsFail`, and the preview hub wired; `AttemptPorts` gained `diagnostics` and `preview`; `InspectionConfig` gained `previews`; `E1-INTERFACE.md` updated.

## Contract for T03a
The attempt must call `ports.diagnostics({ activity, phase, attemptId })` at the start and end of each activity and `ports.preview(attemptId, text)` for streamed model output, each through `bestEffort` from `src/renewal/inspection/index.js`. Not called yet: SP-181 and SP-182 cases fail until it does.

## Findings
- Two audit paths: the host's `config.audit` and Story Play's `story_inspection_audit` row (the EPIC data model). A preview of an unknown attempt has no story to audit and answers `not_found` unaudited.
- `published.version` is the Library edition of the passage the attempt published; empty until published.
- The workspace difference case stays `todo` (target has no diff member).

## Verification
Story Play typecheck, spec tsconfig (`--noEmitOnError false`: clean, the inspection error is gone), `pnpm build`, legacy unit 437/437, eslint and prettier on changed files: PASS. `pnpm check:structure`: no error in T05 files; fails against origin/main on legacy files only (models, stories, legacy story-play, document-collections). Database suites: NOT RUN.
