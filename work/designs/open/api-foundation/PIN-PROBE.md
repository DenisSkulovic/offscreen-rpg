# Installed-pin evidence request | API Foundation E1

Purpose: inspect actual installed Nest/Express and Temporal client implementations, not trust newer public docs or assume a native behavior from a fake. This is read-only, offline, from repository root on main or a current owner-verified checkout. No dependency install, cluster access, credentials, provider spend, file mutation or startup. Missing dependency or pin mismatch is evidence unavailable, not a pass. Do not dump `.env`, kube credentials or lockfile wholesale.

Run this bounded source/metadata probe and return stdout. The package roots are resolved from the actual API and Temporal Runtime importers (not globally installed packages). The probe prints versions and bounded matching source contexts; it makes no native connection. Use existing Node 24 and installed workspace dependencies.

```bash
node --input-type=module <<'JS'
import { createRequire } from 'node:module';
import { existsSync, readFileSync, realpathSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
const inputs = [
  ['apps/api/package.json', '@nestjs/core', '12.0.3', ['nest-application.js', 'nest-application-context.js'], /async (close|dispose|listen)\(|forceCloseConnections|enableShutdownHooks|callBeforeShutdownHook|callShutdownHook/],
  ['apps/api/package.json', '@nestjs/platform-express', '12.0.3', ['express-adapter.js'], /useBodyParser\(|registerParserMiddleware|async close\(|forceCloseConnections|initHttpServer\(/],
  ['packages/platform/temporal-runtime/package.json', '@temporalio/client', '1.24.0', ['connection.js','workflow-client.js'], /withDeadline\(|withAbortSignal\(|firstExecutionRunId|async fetchHistory\(|async describe\(|async result\(|async close\(|getWorkflowExecutionHistory\(|followRuns/],
];
for (const [importer, pkg, expected, names, pattern] of inputs) {
  try {
    const req = createRequire(resolve(importer));
    let root = dirname(realpathSync(req.resolve(pkg)));
    while (true) {
      const path = join(root, 'package.json');
      if (existsSync(path) && JSON.parse(readFileSync(path, 'utf8')).name === pkg) break;
      const parent = dirname(root);
      if (parent === root) throw Error('package root not found');
      root = parent;
    }
    const meta = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    console.log(`\n=== ${pkg} ${meta.version} expected=${expected} match=${meta.version === expected} ===`);
    const files = readdirSync(root, { recursive: true }).filter(p => names.includes(p.split('/').at(-1)) && !p.includes('node_modules/')).slice(0, 8);
    for (const f of files) {
      const lines = readFileSync(join(root,f),'utf8').split('\n');
      const hits = lines.flatMap((l,i) => pattern.test(l) ? [i] : []).slice(0, 14);
      const selected = new Set(hits.flatMap(i => Array.from({length: 13},(_,n)=>i+n-3).filter(j=>j>=0&&j<lines.length)));
      console.log(`--- ${f} (${hits.length} bounded matches) ---`);
      for (const i of [...selected].sort((a,b)=>a-b)) console.log(`${i+1}: ${lines[i]}`);
    }
    if (!files.length) console.log('SOURCE FILE NOT FOUND');
    if (pkg === '@nestjs/platform-express') {
      const r = createRequire(join(root,'package.json'));
      for (const dep of ['express','body-parser']) {
        try { console.log(`${dep} ${r(`${dep}/package.json`).version}`); }
        catch { console.log(`${dep}: metadata unavailable`); }
      }
    }
  } catch(e) { console.log(`UNAVAILABLE ${pkg}: ${e.code ?? e.message}`); }
}
JS
```

Interpretation: verify actual pin; inspect client-only connection and per-RPC abort/deadline scoping, first acknowledged Run ID, exact handle semantics, first-page history and terminal result behavior; inspect Nest listener creation/close, parser limits/verify and shutdown hooks. If output misses a decisive section, request only that source range. Static source is not runtime proof. Follow with a small isolated Nest loopback HTTP/fake-client specimen and explicit native joint test later, only as required by the selected architecture. Do not run Worker, connect to a live namespace or alter current role state for this probe.
