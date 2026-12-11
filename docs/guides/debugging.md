# Debug the API or Worker

**Type:** guide. **Task:** Attach a debugger to the running API or Worker and stop at breakpoints in the TypeScript source. **Reader:** a contributor whose checkout [runs locally](fresh-clone-bootstrap.md).

## Prerequisites

- VS Code or Cursor connected to WSL (the WSL remote), so the editor sees the host processes.
- `pnpm dev` running, or `pnpm --filter @offscreen/api dev` for the API alone.
- Debug only disposable work, such as a scripted story: a paused Worker can miss its activity deadlines.

## Steps

1. Open **Run and Debug** and choose **Attach to Offscreen Node process** (defined in [`.vscode/launch.json`](../../.vscode/launch.json)).
2. In the process picker, choose the application's own `node` process, not the Turbo parent:
   - **API:** the process started with `node --watch` under `apps/api` (for example `dist/src/dev-main.js`).
   - **Worker:** the process `node dist/main.js` under `apps/worker`.
3. Set breakpoints in the TypeScript source under `apps/` or `packages/`. Source maps resolve them from each package's `dist/`.

Node opens its inspector only when you attach. Do not publish or forward the inspector port off your machine.

## Result

Execution stops at your breakpoint and the editor shows the TypeScript source line.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| The session disconnects after an edit | The API restarted on the new build | Attach again to the new API process |
| Worker edits do not hit the breakpoint | The Worker is not restarted on edits | Restart `pnpm dev`, then attach again |
