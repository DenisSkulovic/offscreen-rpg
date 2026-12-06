# @offscreen/worker

`apps/worker` is the dormant composition root for background processing. It owns no business work, and no workload is compiled into it yet. The executable fails closed: `node dist/main.js` prints a static message to stderr and exits with status 1, whatever the environment.

A future real workload (for example a native Temporal Worker, or a queue consumer) is written in a package and registered here with its own native SDK composition. Nothing in this app is Temporal-specific. Boundary laws: [architecture boundaries](../../.agents/rules/architecture-boundaries.md). Design: [first Worker](../../work/designs/archive/worker-pod/FIRST-WORKER.md).

```bash
pnpm --filter @offscreen/worker typecheck
pnpm exec turbo run test --filter=@offscreen/worker   # builds, then runs the offline refusal test
```

No Worker image, Deployment or health listener exists until a real workload is selected.
