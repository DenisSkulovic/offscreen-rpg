/** DEV-07E-05 historical YAML qualification evidence only; not a maintained verification entrypoint. */
import fs from 'node:fs';
import yaml from 'yaml';

const doc = yaml.parse(fs.readFileSync('.github/workflows/code.yml', 'utf8'));
const steps = doc.jobs.code.steps.filter((s) => s.name);
const names = steps.map((s) => s.name);

const fmt = names.indexOf('Check formatting');
const build = names.indexOf('Build typed lint prerequisites');
const web = names.indexOf('Lint web (React/Next/TanStack + import boundaries)');
const typed = names.indexOf('Lint typed production');
const tc = names.indexOf('Typecheck');

if (build !== fmt + 1) throw new Error('build not immediately after format');
if (web !== build + 1) throw new Error('web not immediately after build');
if (typed !== web + 1) throw new Error('typed not immediately after web');
if (tc !== typed + 1) throw new Error('typecheck not immediately after typed');

const bStep = steps.find((s) => s.name === 'Build typed lint prerequisites');
const tStep = steps.find((s) => s.name === 'Lint typed production');
const wStep = steps.find(
  (s) => s.name === 'Lint web (React/Next/TanStack + import boundaries)',
);

const depsIf = "${{ !cancelled() && steps.dependencies.outcome == 'success' }}";
const typedIf =
  "${{ !cancelled() && steps.typed_lint_build.outcome == 'success' }}";
const buildRun =
  'pnpm turbo run build --filter=@offscreen/api... --filter=@offscreen/worker... --filter=@offscreen/models... --filter=@offscreen/usage... --filter=@offscreen/story-play...';

if (bStep.id !== 'typed_lint_build') throw new Error('bad build id');
if (bStep.if !== depsIf) throw new Error(`build if mismatch: ${bStep.if}`);
if (wStep.if !== depsIf) throw new Error(`web if mismatch: ${wStep.if}`);
if (tStep.if !== typedIf) throw new Error(`typed if mismatch: ${tStep.if}`);
if (bStep.run !== buildRun) throw new Error(`build run mismatch: ${bStep.run}`);
if (tStep.run !== 'pnpm lint:typed') throw new Error('typed run mismatch');
if (wStep.run !== 'pnpm lint:web') throw new Error('web run mismatch');

console.log(
  'YAML parse OK; step order, conditions and commands match assignment.',
);
