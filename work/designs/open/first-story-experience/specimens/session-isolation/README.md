# Session isolation specimens

Disposable, provider-free investigation fixtures for the [report](../../SESSION-ISOLATION-INVESTIGATION.md). Not product source. `candidate/` holds copies of production files with the proposed edits.

From a checkout of the investigated revision:

```sh
pnpm install --offline --frozen-lockfile
pnpm exec turbo run build --filter=@offscreen/authn... --filter=@offscreen/story-play...
cd work/designs/open/first-story-experience/specimens/session-isolation
ln -s ../../../../../../packages/web/authn/node_modules node_modules
ln -s ../../../../../../../packages/web/authn/node_modules next/node_modules

# B, C, D
node node_modules/vitest/vitest.mjs run --root . -c vitest.config.mjs

# A: real Chromium against a production build, synthetic identity API on 3910/3911
cd next && node node_modules/next/dist/bin/next build && node drive.mjs
```

Vitest failures are findings: assertions state the requirement, and the incumbent is expected to fail some. `preload.mjs` maps the in-network API origin to the local synthetic API so the real `requireUser` runs unmodified.
