import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import {
  applicationDomain,
  runtimeCycles,
  sortEdges,
  storyEngineDomain,
  stronglyConnectedComponents,
  typeOnlyCycles,
} from './module-graph-core.mjs';
import {
  ALLOWED_DB_EXPORT_SUBPATHS,
  buildModuleGraph,
  scanModuleGraph,
  collectRequireSpecifiers,
  DB_PACKAGE,
  isApplicationImportBanScope,
  isForbiddenApplicationSpecifier,
  isProductionSource,
  renderHuman,
  renderMermaid,
  resolveRelative,
  RESTRICTED_SUBPATH_IMPORTERS,
  RETIRED_DB_EXPORT_SUBPATHS,
  SCHEMA,
} from './module-graph.mjs';

const require = createRequire(import.meta.url);
const typescript = require('typescript');

test('an acyclic four-node graph has no strongly connected component', () => {
  const nodes = ['a', 'b', 'c', 'd'];
  const edges = [
    { from: 'a', to: 'd', kind: 'runtime' },
    { from: 'b', to: 'c', kind: 'runtime' },
    { from: 'a', to: 'b', kind: 'runtime' },
  ];
  assert.deepEqual(stronglyConnectedComponents(nodes, edges), []);
  assert.deepEqual(runtimeCycles(nodes, edges), []);
});

test('a three-node runtime cycle is reported as one sorted component', () => {
  const nodes = ['c', 'a', 'b'];
  const edges = [
    { from: 'c', to: 'a', kind: 'runtime' },
    { from: 'a', to: 'b', kind: 'runtime' },
    { from: 'b', to: 'c', kind: 'reexport' },
  ];
  assert.deepEqual(runtimeCycles(nodes, edges), [['a', 'b', 'c']]);
});

test('type-only edges do not become a runtime cycle', () => {
  const nodes = ['stories', 'storyteller', 'documents'];
  const edges = [
    { from: 'stories', to: 'storyteller', kind: 'type-only' },
    { from: 'storyteller', to: 'stories', kind: 'type-only' },
    { from: 'stories', to: 'documents', kind: 'runtime' },
  ];
  assert.deepEqual(runtimeCycles(nodes, edges), []);
  assert.deepEqual(typeOnlyCycles(nodes, edges), [['stories', 'storyteller']]);
});

test('edge order does not change the component result', () => {
  const nodes = ['a', 'b'];
  const forward = [
    { from: 'b', to: 'a', kind: 'dynamic' },
    { from: 'a', to: 'b', kind: 'runtime' },
  ];
  const reverse = [...forward].reverse();
  assert.deepEqual(
    runtimeCycles(nodes, forward),
    runtimeCycles(nodes, reverse),
  );
  assert.deepEqual(
    sortEdges(reverse).map((edge) => edge.from),
    ['a', 'b'],
  );
});

test('index.js resolves to the TypeScript source under NodeNext', () => {
  const files = new Set([
    'packages/application/src/stories/index.ts',
    'packages/application/src/storyteller/recovery.ts',
  ]);
  assert.equal(
    resolveRelative(
      'packages/application/src/stories/index.ts',
      '../storyteller/recovery.js',
      files,
    ),
    'packages/application/src/storyteller/recovery.ts',
  );
  assert.equal(
    resolveRelative(
      'packages/application/src/stories/reader.ts',
      './index.js',
      files,
    ),
    'packages/application/src/stories/index.ts',
  );
});

test('a declared workspace import is a resolved source edge', () => {
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('packages/domain/story-interface', '@offscreen/story-interface', {
        './stories': './dist/stories.js',
      }),
      packageRecord(
        'packages/application',
        '@offscreen/application',
        { '.': './dist/index.js' },
        { '@offscreen/story-interface': 'workspace:*' },
      ),
    ],
    sources: [
      {
        path: 'packages/application/src/stories/index.ts',
        text: "import { story } from '@offscreen/story-interface/stories';\nexport const value = story;\n",
      },
    ],
  });
  assert.equal(report.result, 'clear');
  assert.equal(report.sourceEdges[0]?.resolved, true);
  assert.equal(report.sourceEdges[0]?.toPackage, '@offscreen/story-interface');
  assert.deepEqual(report.errors, []);
});

test('an undeclared production import and a missing export name the source file', () => {
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('packages/domain/story-interface', '@offscreen/story-interface', {
        './stories': './dist/stories.js',
      }),
      packageRecord('packages/application', '@offscreen/application', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/application/src/stories/index.ts',
        text: "import { story } from '@offscreen/story-interface/missing';\nimport { other } from '@offscreen/story-interface/stories';\n",
      },
    ],
  });
  const codes = report.mismatches.map(
    (item) => `${item.code} ${item.file} ${item.specifier}`,
  );
  assert.ok(
    codes.includes(
      'unknown-export-subpath packages/application/src/stories/index.ts @offscreen/story-interface/missing',
    ),
  );
  assert.ok(
    codes.includes(
      'undeclared-production-import packages/application/src/stories/index.ts @offscreen/story-interface/stories',
    ),
  );
  assert.equal(report.result, 'fail');
});

test('a missing relative file is reported and a type-only cycle stays out of runtime', () => {
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('packages/application', '@offscreen/application', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/application/src/stories/index.ts',
        text: "import type { Draft } from '../storyteller/publication.js';\nimport { gone } from './absent.js';\n",
      },
      {
        path: 'packages/application/src/storyteller/publication.ts',
        text: "import type { Story } from '../stories/index.js';\n",
      },
    ],
  });
  assert.deepEqual(report.domainRuntimeSccs, []);
  assert.deepEqual(report.domainTypeOnlySccs, [['stories', 'storyteller']]);
  assert.ok(
    report.mismatches.some(
      (item) =>
        item.code === 'unresolved-relative' &&
        item.file === 'packages/application/src/stories/index.ts' &&
        item.specifier === './absent.js',
    ),
  );
  assert.equal(report.result, 'observed');
  assert.equal(renderHuman(report).includes('PASS'), false);
});

test('a JSON import resolves when the file exists beside the source scan', () => {
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    exists: (relative) =>
      relative === 'packages/domain/storyteller/src/profiles/definitions/quiet.json',
    packages: [
      packageRecord('packages/domain/storyteller', '@offscreen/storyteller', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/domain/storyteller/src/profiles/index.ts',
        text: "import quiet from './definitions/quiet.json';\nexport const profile = quiet;\n",
      },
    ],
  });
  assert.equal(report.mismatches.length, 0);
});

test('stylesheet imports are not missing TypeScript modules', () => {
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('apps/web', '@offscreen/web', { '.': './dist/index.js' }),
    ],
    sources: [
      {
        path: 'apps/web/src/features/play/ui/story-frame.tsx',
        text: "import './story-frame.css';\n",
      },
    ],
  });
  assert.equal(report.mismatches.length, 0);
  assert.equal(report.result, 'clear');
});

test('tests may use devDependencies and stay off the production graph', () => {
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('packages/domain/story-interface', '@offscreen/story-interface', {
        '.': './dist/index.js',
      }),
      packageRecord(
        'packages/application',
        '@offscreen/application',
        { '.': './dist/index.js' },
        {},
        { '@offscreen/story-interface': 'workspace:*' },
      ),
    ],
    sources: [
      {
        path: 'packages/application/src/stories/index.test.ts',
        text: "import { story } from '@offscreen/story-interface';\n",
      },
      {
        path: 'packages/application/dist/stories/generated.ts',
        text: "import { story } from '@offscreen/story-interface';\n",
      },
    ],
  });
  assert.equal(
    isProductionSource('packages/application/src/stories/index.test.ts'),
    false,
  );
  assert.equal(
    isProductionSource('packages/application/dist/stories/generated.ts'),
    false,
  );
  assert.equal(report.sourceEdges[0]?.production, false);
  assert.equal(report.result, 'clear');
});

test('a manifest dependency cycle fails and a missing baseline cannot pass', () => {
  const cycle = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord(
        'packages/foundation/cache',
        '@offscreen/cache',
        { '.': './dist/index.js' },
        { '@offscreen/application': 'workspace:*' },
      ),
      packageRecord(
        'packages/application',
        '@offscreen/application',
        { '.': './dist/index.js' },
        { '@offscreen/cache': 'workspace:*' },
      ),
    ],
    sources: [],
  });
  assert.equal(cycle.result, 'fail');
  assert.equal(cycle.errors[0]?.code, 'package-dependency-cycle');

  const missing = buildModuleGraph({
    baselineSha: null,
    typescript,
    packages: [],
    sources: [],
  });
  assert.equal(missing.result, 'unavailable');
  assert.equal(renderHuman(missing).includes('PASS'), false);
  const unparsed = buildModuleGraph({
    baselineSha: 'abc',
    typescript: null,
    packages: [],
    sources: [],
  });
  assert.equal(unparsed.errors[0]?.code, 'parser-unavailable');
  assert.equal(renderHuman(unparsed).includes('PASS'), false);
});

test('json is stable and mermaid is a compact flowchart', () => {
  const input = {
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('packages/application', '@offscreen/application', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/application/src/stories/index.ts',
        text: "import { admission } from '../storyteller/admission.js';\n",
      },
      {
        path: 'packages/application/src/storyteller/admission.ts',
        text: "export const admission = 1;\nimport { story } from '../stories/index.js';\n",
      },
    ],
  };
  const first = JSON.stringify(buildModuleGraph(input));
  const second = JSON.stringify(buildModuleGraph(input));
  assert.equal(first, second);
  const report = buildModuleGraph(input);
  assert.equal(report.schema, SCHEMA);
  const mermaid = renderMermaid(report);
  assert.match(mermaid, /^flowchart LR\n/u);
  assert.match(mermaid, /stories --> storyteller/u);
  assert.match(mermaid, /storyteller --> stories/u);
});

test('the command refuses a root that has no Git baseline', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'module-graph-'));
  try {
    const result = spawnSync(
      globalThis.process.execPath,
      ['scripts/repo-tools/module-graph.mjs', '--root', root, '--json'],
      { cwd: path.resolve(import.meta.dirname, '..', '..'), encoding: 'utf8' },
    );
    assert.equal(result.status, 2);
    assert.match(result.stdout, /"result": "unavailable"/u);
    assert.equal(result.stdout.includes('PASS'), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function packageRecord(
  directory,
  name,
  exportsField,
  dependencies = {},
  devDependencies = {},
) {
  return {
    directory,
    name,
    manifest: { name, exports: exportsField, dependencies, devDependencies },
  };
}

test('a synthetic forbidden application import in production scope fails', () => {
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('apps/api', '@offscreen/api', { '.': './dist/index.js' }),
      packageRecord('packages/application', '@offscreen/application', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'apps/api/src/app.ts',
        text: "import { createDrafts } from '@offscreen/application/drafts';\n",
      },
    ],
  });
  assert.equal(report.result, 'fail');
  assert.ok(
    report.errors.some(
      (item) =>
        item.code === 'forbidden-production-application-import' &&
        item.file === 'apps/api/src/app.ts',
    ),
  );
});

test('comment-only application mention and legacy test imports stay out of scope', () => {
  const host = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('apps/worker', '@offscreen/worker', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'apps/worker/src/runtime/index.ts',
        text: "// import { createOutbox } from '@offscreen/application/outbox';\nexport const ready = true;\n",
      },
    ],
  });
  assert.ok(
    !host.errors.some(
      (item) => item.code === 'forbidden-production-application-import',
    ),
  );
  assert.equal(
    isApplicationImportBanScope('packages/application/test/wr07b.test.mjs'),
    false,
  );
  assert.equal(
    isForbiddenApplicationSpecifier('@offscreen/application/stories'),
    true,
  );
  const legacy = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [
      packageRecord('packages/application', '@offscreen/application', {
        '.': './dist/index.js',
        './stories': './dist/stories/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/application/test/compat.test.mjs',
        text: "import { StoryError } from '@offscreen/application/stories';\n",
      },
    ],
  });
  assert.ok(
    !legacy.errors.some(
      (item) => item.code === 'forbidden-production-application-import',
    ),
  );
});

test('repo-tools require of application fails and comments do not', () => {
  assert.deepEqual(
    collectRequireSpecifiers(
      "const mod = require('@offscreen/application/outbox');\n",
    ).map((item) => item.specifier),
    ['@offscreen/application/outbox'],
  );
  assert.deepEqual(
    collectRequireSpecifiers("// require('@offscreen/application/outbox')\n"),
    [],
  );
  const report = buildModuleGraph({
    baselineSha: 'abc',
    typescript,
    packages: [],
    sources: [
      {
        path: 'scripts/repo-tools/synthetic-forbidden.mjs',
        text: "const x = require('@offscreen/application/drafts');\n",
      },
    ],
  });
  assert.equal(report.result, 'fail');
  assert.ok(
    report.errors.some(
      (item) => item.code === 'forbidden-production-application-import',
    ),
  );
});

test('application domains are the first source subdirectory', () => {
  assert.equal(
    applicationDomain('packages/application/src/stories/index.ts'),
    'stories',
  );
  assert.equal(
    applicationDomain('packages/application/src/storyteller/publication.ts'),
    'storyteller',
  );
  assert.equal(applicationDomain('packages/application/src/index.ts'), null);
  assert.equal(applicationDomain('packages/foundation/cache/src/index.ts'), null);
});

test('story engine domains map the four production namespaces', () => {
  assert.equal(
    storyEngineDomain('packages/story-engine/src/stories/index.ts'),
    'story-engine:authority.stories',
  );
  assert.equal(
    storyEngineDomain('packages\\story-engine\\src\\campaign\\narration.ts'),
    'story-engine:authority.campaign',
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/src/storyteller/admission.ts'),
    'story-engine:writer',
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/src/generations/orchestrator.ts'),
    'story-engine:generation',
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/src/stories/nested/module.ts'),
    'story-engine:authority.stories',
  );
});

test('story engine domain refuses lookalike, test, generated and non-module paths', () => {
  assert.equal(
    storyEngineDomain('packages/story-engine-extra/src/stories/index.ts'),
    null,
  );
  assert.equal(
    storyEngineDomain('packages/application/src/stories/index.ts'),
    null,
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/src/stories/index.test.ts'),
    null,
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/src/stories/__tests__/helper.ts'),
    null,
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/src/campaign/generated/stub.ts'),
    null,
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/src/dist/stories/index.ts'),
    null,
  );
  assert.equal(storyEngineDomain('packages/story-engine/src/index.ts'), null);
  assert.equal(storyEngineDomain('packages/story-engine/src/stories'), null);
  assert.equal(
    storyEngineDomain('packages/story-engine/src/custody/ledger.ts'),
    null,
  );
  assert.equal(
    storyEngineDomain('packages/story-engine/dist/stories/index.ts'),
    null,
  );
});

const storyEnginePackage = packageRecord(
  'packages/story-engine',
  '@offscreen/story-engine',
  { '.': './dist/index.js' },
);

test('story engine runtime same-domain relative import forms a file SCC', () => {
  const report = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [storyEnginePackage],
    sources: [
      {
        path: 'packages/story-engine/src/stories/a.ts',
        text: "import { b } from './b.js';\nexport const a = b;\n",
      },
      {
        path: 'packages/story-engine/src/stories/b.ts',
        text: "import { a } from './a.js';\nexport const b = a;\n",
      },
    ],
  });
  assert.deepEqual(report.storyEngineRuntimeFileSccs, [
    [
      'packages/story-engine/src/stories/a.ts',
      'packages/story-engine/src/stories/b.ts',
    ],
  ]);
  assert.deepEqual(report.storyEngineRuntimeDomainSccs, []);
  assert.equal(report.storyEngineFileEdges.length, 2);
});

test('story engine type-only same-domain import forms only a type-only file SCC', () => {
  const report = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [storyEnginePackage],
    sources: [
      {
        path: 'packages/story-engine/src/stories/a.ts',
        text: "import type { B } from './b.js';\nexport type A = B;\n",
      },
      {
        path: 'packages/story-engine/src/stories/b.ts',
        text: "import type { A } from './a.js';\nexport type B = A;\n",
      },
    ],
  });
  assert.deepEqual(report.storyEngineRuntimeFileSccs, []);
  assert.deepEqual(report.storyEngineTypeOnlyFileSccs, [
    [
      'packages/story-engine/src/stories/a.ts',
      'packages/story-engine/src/stories/b.ts',
    ],
  ]);
});

test('known authority-writer debt warns and a sixth runtime import fails', () => {
  const admission = {
    path: 'packages/story-engine/src/storyteller/admission.ts',
    text: 'export const prepareStorytellerResolution = 1;\n',
  };
  const known = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [storyEnginePackage],
    sources: [
      admission,
      {
        path: 'packages/story-engine/src/stories/resolution.ts',
        text: "import { prepareStorytellerResolution } from '../storyteller/admission.js';\n",
      },
    ],
  });
  assert.ok(
    known.warnings.some((item) => item.code === 'authority-writer-debt'),
  );
  assert.ok(
    !known.errors.some(
      (item) => item.code === 'forbidden-authority-writer-import',
    ),
  );

  const forbidden = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [storyEnginePackage],
    sources: [
      admission,
      {
        path: 'packages/story-engine/src/stories/new.ts',
        text: "import { prepareStorytellerResolution } from '../storyteller/admission.js';\n",
      },
    ],
  });
  assert.ok(
    forbidden.errors.some(
      (item) =>
        item.code === 'forbidden-authority-writer-import' &&
        item.file === 'packages/story-engine/src/stories/new.ts',
    ),
  );
  assert.equal(forbidden.result, 'fail');
});

test('type-only authority to writer import stays neutral', () => {
  const report = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [storyEnginePackage],
    sources: [
      {
        path: 'packages/story-engine/src/storyteller/admission.ts',
        text: 'export type StorytellerAdmission = { ready: true };\n',
      },
      {
        path: 'packages/story-engine/src/stories/resolution.ts',
        text: "import type { StorytellerAdmission } from '../storyteller/admission.js';\n",
      },
    ],
  });
  assert.ok(
    !report.warnings.some((item) => item.code === 'authority-writer-debt'),
  );
  assert.ok(
    !report.errors.some(
      (item) => item.code === 'forbidden-authority-writer-import',
    ),
  );
  assert.deepEqual(report.storyEngineRuntimeDomainSccs, []);
});

test('forbidden engine-to-lab and pure-to-engine package runtime imports fail', () => {
  const engineToLab = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      storyEnginePackage,
      packageRecord('packages/platform/lab-support', '@offscreen/lab-support', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/story-engine/src/stories/index.ts',
        text: "import { bench } from '@offscreen/lab-support';\nexport const value = bench;\n",
      },
    ],
  });
  assert.ok(
    engineToLab.errors.some((item) => item.code === 'forbidden-engine-to-lab'),
  );

  const pureToEngine = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      storyEnginePackage,
      packageRecord(
        'packages/game',
        '@offscreen/game',
        { '.': './dist/index.js' },
        { '@offscreen/story-engine': 'workspace:*' },
      ),
    ],
    sources: [
      {
        path: 'packages/game/src/effects.ts',
        text: "import { createStoryResolution } from '@offscreen/story-engine';\nexport const ready = createStoryResolution;\n",
      },
    ],
  });
  assert.ok(
    pureToEngine.errors.some(
      (item) => item.code === 'forbidden-pure-to-application',
    ),
  );
});

test('legacy application graph fields and schema stay stable', () => {
  const report = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [storyEnginePackage],
    sources: [
      {
        path: 'packages/story-engine/src/stories/index.ts',
        text: 'export const ready = true;\n',
      },
    ],
  });
  assert.equal(report.schema, SCHEMA);
  assert.ok(Array.isArray(report.domainEdges));
  assert.ok(Array.isArray(report.runtimePackageSccs));
  assert.ok(Array.isArray(report.storyEngineFileEdges));
  assert.ok(Array.isArray(report.storyEngineRuntimeFileSccs));
});

const gameAuthorityProtocolPackage = packageRecord(
  'packages/domain/game-authority-protocol',
  '@offscreen/game-authority-protocol',
  { './game-authority': './dist/src/game-authority.js' },
);

test('forbidden private authority protocol import rejects web and workflows production sources', () => {
  const webRejected = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      gameAuthorityProtocolPackage,
      packageRecord('apps/web', '@offscreen/web', { '.': './dist/index.js' }),
    ],
    sources: [
      {
        path: 'apps/web/src/features/play/lib/authority.ts',
        text: "import { gameAuthoritySeamVersion } from '@offscreen/game-authority-protocol/game-authority';\nexport const version = gameAuthoritySeamVersion;\n",
      },
    ],
  });
  assert.ok(
    webRejected.errors.some(
      (item) =>
        item.code === 'forbidden-private-authority-protocol' &&
        item.file === 'apps/web/src/features/play/lib/authority.ts',
    ),
  );
  assert.equal(webRejected.result, 'fail');

  const workflowsTypeOnly = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      gameAuthorityProtocolPackage,
      packageRecord('packages/workflows', '@offscreen/workflows', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/workflows/src/storyteller-round.ts',
        text: "import type { gameAuthoritySeamVersion } from '@offscreen/game-authority-protocol/game-authority';\nexport type Version = typeof gameAuthoritySeamVersion;\n",
      },
    ],
  });
  assert.ok(
    workflowsTypeOnly.errors.some(
      (item) =>
        item.code === 'forbidden-private-authority-protocol' &&
        item.file === 'packages/workflows/src/storyteller-round.ts',
    ),
  );
  assert.equal(workflowsTypeOnly.result, 'fail');

  const apiAccepted = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      gameAuthorityProtocolPackage,
      packageRecord(
        'apps/api',
        '@offscreen/api',
        { '.': './dist/index.js' },
        { '@offscreen/game-authority-protocol': 'workspace:*' },
      ),
    ],
    sources: [
      {
        path: 'apps/api/src/modules/stories/game-authority-client.ts',
        text: "import { gameAuthoritySeamVersion } from '@offscreen/game-authority-protocol/game-authority';\nexport const version = gameAuthoritySeamVersion;\n",
      },
    ],
  });
  assert.ok(
    !apiAccepted.errors.some(
      (item) => item.code === 'forbidden-private-authority-protocol',
    ),
  );
  assert.equal(apiAccepted.result, 'clear');
});

test('retired @offscreen/contracts imports fail for runtime and type-only sources', () => {
  for (const text of [
    "import { story } from '@offscreen/contracts/stories';\nexport const value = story;\n",
    "import type { Story } from '@offscreen/contracts/stories';\nexport type Value = Story;\n",
  ]) {
    const report = buildModuleGraph({
      baselineSha: 'test',
      typescript,
      packages: [
        packageRecord('packages/application', '@offscreen/application', {
          '.': './dist/index.js',
        }),
      ],
      sources: [
        {
          path: 'packages/application/src/stories/index.ts',
          text,
        },
      ],
    });
    assert.ok(
      report.errors.some((item) => item.code === 'forbidden-retired-contracts-import'),
      text,
    );
    assert.equal(report.result, 'fail', text);
  }
});

test('manifest dependency on retired @offscreen/contracts fails closed', () => {
  const report = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      packageRecord(
        'packages/game',
        '@offscreen/game',
        { '.': './dist/index.js' },
        { '@offscreen/contracts': 'workspace:*' },
      ),
    ],
    sources: [],
  });
  assert.ok(
    report.errors.some(
      (item) => item.code === 'forbidden-retired-contracts-dependency',
    ),
  );
  assert.equal(report.result, 'fail');
});

test('leaf interface type-only import of story-engine fails', () => {
  const report = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      storyEnginePackage,
      packageRecord('packages/domain/story-interface', '@offscreen/story-interface', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/domain/story-interface/src/stories.ts',
        text: "import type { StoryResolution } from '@offscreen/story-engine';\nexport type Probe = StoryResolution;\n",
      },
    ],
  });
  assert.ok(
    report.errors.some((item) => item.code === 'forbidden-pure-to-application'),
  );
  assert.equal(report.result, 'fail');
});

test('web production source importing private authority protocol fails type-only', () => {
  const report = buildModuleGraph({
    baselineSha: 'test',
    typescript,
    packages: [
      gameAuthorityProtocolPackage,
      packageRecord('apps/web', '@offscreen/web', { '.': './dist/index.js' }),
    ],
    sources: [
      {
        path: 'apps/web/src/features/play/lib/version.ts',
        text: "import type { gameAuthoritySeamVersion } from '@offscreen/game-authority-protocol/game-authority';\nexport type Version = typeof gameAuthoritySeamVersion;\n",
      },
    ],
  });
  assert.ok(
    report.errors.some(
      (item) =>
        item.code === 'forbidden-private-authority-protocol' &&
        item.file === 'apps/web/src/features/play/lib/version.ts',
    ),
  );
  assert.equal(report.result, 'fail');
});

/** One synthetic source importing the restricted Usage composition subpath. */
function compositionImportReport(importerPackage, importerPath) {
  return buildModuleGraph({
    baselineSha: 'comp1',
    typescript,
    packages: [
      packageRecord('packages/commerce/usage', '@offscreen/usage', {
        '.': './dist/src/index.js',
        './composition': './dist/src/composition/index.js',
      }),
      packageRecord('packages/domain/story-play', '@offscreen/story-play', {
        '.': './dist/index.js',
      }),
      packageRecord('packages/domain/stories', '@offscreen/stories', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: importerPath,
        text: "import { financeTransaction } from '@offscreen/usage/composition';\nexport const x = financeTransaction;\n",
      },
    ],
  });
}

test('the Usage composition subpath is importable only by story-play and Usage', () => {
  assert.deepEqual(
    [...RESTRICTED_SUBPATH_IMPORTERS['@offscreen/usage/composition']].sort(),
    ['@offscreen/story-play', '@offscreen/usage'],
  );
  for (const [pkg, file] of [
    ['@offscreen/story-play', 'packages/domain/story-play/src/steps/settle.ts'],
    ['@offscreen/usage', 'packages/commerce/usage/test/unit/composition.test.ts'],
  ]) {
    const report = compositionImportReport(pkg, file);
    assert.equal(
      report.errors.some((item) => item.code === 'forbidden-restricted-subpath'),
      false,
      file,
    );
  }
  for (const file of [
    'packages/domain/stories/src/index.ts',
    'packages/domain/stories/test/unit/x.test.ts',
  ]) {
    const report = compositionImportReport('@offscreen/stories', file);
    assert.ok(
      report.errors.some((item) => item.code === 'forbidden-restricted-subpath'),
      file,
    );
    assert.equal(report.result, 'fail');
  }
});

test('DB manifest rejects domain workspace dependencies outside dev config', () => {
  const report = buildModuleGraph({
    baselineSha: 'db10',
    typescript,
    packages: [
      packageRecord(
        'packages/foundation/db',
        DB_PACKAGE,
        { '.': './dist/index.js', './migrate': './dist/migrate.js' },
        {
          '@offscreen/story-persistence': 'workspace:*',
          'drizzle-orm': '0.45.2',
        },
        { '@offscreen/config': 'workspace:*' },
      ),
    ],
    sources: [],
  });
  assert.ok(
    report.errors.some(
      (item) => item.code === 'forbidden-db-workspace-dependency',
    ),
  );
  assert.equal(report.result, 'fail');
});

test('retired @offscreen/db schema subpaths fail even when aliased in exports', () => {
  const report = buildModuleGraph({
    baselineSha: 'db10',
    typescript,
    packages: [
      packageRecord(
        'packages/foundation/db',
        DB_PACKAGE,
        {
          '.': './dist/index.js',
          './storyteller-schema': './dist/schema.js',
        },
        {},
        {},
      ),
      packageRecord('packages/story-engine', '@offscreen/story-engine', {
        '.': './dist/index.js',
      }),
    ],
    sources: [
      {
        path: 'packages/story-engine/src/stories/index.ts',
        text: "import { storytellerPublication } from '@offscreen/db/storyteller-schema';\nexport const x = storytellerPublication;\n",
      },
    ],
  });
  assert.ok(
    report.errors.some(
      (item) =>
        item.code === 'forbidden-db-export-subpath' ||
        item.code === 'forbidden-retired-db-import',
    ),
  );
  assert.equal(report.result, 'fail');
  assert.ok(RETIRED_DB_EXPORT_SUBPATHS.has('storyteller-schema'));
  assert.ok(ALLOWED_DB_EXPORT_SUBPATHS.has('migrate'));
});

test('identity persistence leaf rejects workspace runtime dependencies', () => {
  const report = buildModuleGraph({
    baselineSha: 'db10',
    typescript,
    packages: [
      packageRecord(
        'packages/platform/identity-persistence',
        '@offscreen/identity-persistence',
        { './auth': './dist/auth.js' },
        { '@offscreen/db': 'workspace:*', 'drizzle-orm': '0.45.2' },
      ),
    ],
    sources: [],
  });
  assert.ok(
    report.errors.some(
      (item) => item.code === 'forbidden-persistence-leaf-dependency',
    ),
  );
  assert.equal(report.result, 'fail');
});

test('SQL-free closure from campaign-contracts rejects forbidden SQL package dependency', () => {
  const report = buildModuleGraph({
    baselineSha: 'hor-dom-02',
    typescript,
    packages: [
      packageRecord(
        'packages/domain/campaign-contracts',
        '@offscreen/campaign-contracts',
        { './narrative-campaign': './dist/src/narrative-campaign/index.js' },
        { '@offscreen/db': 'workspace:*' },
      ),
      packageRecord(
        'packages/foundation/db',
        DB_PACKAGE,
        { '.': './dist/index.js' },
        { 'drizzle-orm': '0.45.2' },
      ),
    ],
    sources: [],
  });
  assert.ok(
    report.errors.some(
      (item) =>
        item.code === 'forbidden-sql-free-closure' &&
        item.message.includes('@offscreen/campaign-contracts'),
    ),
  );
  assert.equal(report.result, 'fail');
});

test('SQL-free closure from web rejects transitive story-persistence type imports', () => {
  const report = buildModuleGraph({
    baselineSha: 'db10',
    typescript,
    packages: [
      packageRecord('apps/web', '@offscreen/web', { '.': './dist/index.js' }),
      packageRecord('packages/game', '@offscreen/game', {
        '.': './dist/index.js',
      }),
      packageRecord(
        'packages/domain/story-persistence',
        '@offscreen/story-persistence',
        { './stories': './dist/stories.js' },
        {
          '@offscreen/identity-persistence': 'workspace:*',
          'drizzle-orm': '0.45.2',
        },
      ),
    ],
    sources: [
      {
        path: 'apps/web/src/features/play/ui/frame.tsx',
        text: "import type { story } from '@offscreen/story-persistence/stories';\nexport type Probe = typeof story;\n",
      },
    ],
  });
  assert.ok(
    report.errors.some((item) => item.code === 'forbidden-sql-free-closure'),
  );
  assert.equal(report.result, 'fail');
});

test('SQL-free closure reports a path without revisiting nodes', () => {
  const report = buildModuleGraph({
    baselineSha: 'db10',
    typescript,
    packages: [
      packageRecord(
        'packages/workflows',
        '@offscreen/workflows',
        { '.': './dist/index.js' },
        { '@offscreen/game': 'workspace:*' },
      ),
      packageRecord('packages/game', '@offscreen/game', {
        '.': './dist/index.js',
      }),
      packageRecord('packages/platform/outbox', '@offscreen/outbox', {
        './schema': './dist/schema.js',
      }),
    ],
    sources: [
      {
        path: 'packages/workflows/src/demo.ts',
        text: "export { outbox } from '@offscreen/outbox/schema';\n",
      },
    ],
  });
  const hit = report.errors.find(
    (item) =>
      item.code === 'forbidden-sql-free-closure' &&
      item.message.includes('@offscreen/workflows'),
  );
  assert.ok(hit);
  assert.match(hit.message, /@offscreen\/workflows → @offscreen\/outbox/);
  assert.equal(report.result, 'fail');
});

function writeRepoFile(root, relative, text) {
  const absolute = path.join(root, relative);
  mkdirSync(path.dirname(absolute), { recursive: true });
  writeFileSync(absolute, text);
}

function gitFixture(root, args) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Fixture',
      GIT_AUTHOR_EMAIL: 'fixture@example.com',
      GIT_COMMITTER_NAME: 'Fixture',
      GIT_COMMITTER_EMAIL: 'fixture@example.com',
    },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('grouped scan diagnoses an undeclared import, then a declared edge', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'ac02-graph-'));
  try {
    writeRepoFile(
      root,
      'pnpm-workspace.yaml',
      'packages:\n  - "packages/*"\n  - "packages/platform/*"\n',
    );
    writeRepoFile(
      root,
      'packages/fixture/package.json',
      JSON.stringify({
        name: '@offscreen/fixture',
        exports: { '.': './src/index.ts' },
      }),
    );
    writeRepoFile(root, 'packages/fixture/src/index.ts', 'export const flat = 1;\n');
    writeRepoFile(
      root,
      'packages/platform/nested/package.json',
      JSON.stringify({
        name: '@offscreen/nested',
        exports: { '.': './src/index.ts' },
      }),
    );
    writeRepoFile(
      root,
      'packages/platform/nested/src/index.ts',
      "import { flat } from '@offscreen/fixture';\nexport const nested = flat;\n",
    );
    writeRepoFile(root, 'packages/readme-only/README.md', '# placeholder\n');
    gitFixture(root, ['init']);
    gitFixture(root, ['add', '.']);
    gitFixture(root, ['commit', '-m', 'fixture']);

    const undeclared = scanModuleGraph(root);
    const error = undeclared.errors.find(
      (item) => item.code === 'undeclared-production-import',
    );
    assert.ok(error);
    assert.equal(error.file, 'packages/platform/nested/src/index.ts');
    assert.equal(error.specifier, '@offscreen/fixture');
    const pending = undeclared.sourceEdges.find(
      (item) => item.fromPackage === '@offscreen/nested',
    );
    assert.equal(pending.toPackage, '@offscreen/fixture');
    assert.equal(
      undeclared.declaredEdges.some(
        (item) =>
          item.from === '@offscreen/nested' && item.to === '@offscreen/fixture',
      ),
      false,
    );
    assert.ok(
      !undeclared.packages.some((item) => item.directory === 'packages/readme-only'),
    );

    writeRepoFile(
      root,
      'packages/platform/nested/package.json',
      JSON.stringify({
        name: '@offscreen/nested',
        exports: { '.': './src/index.ts' },
        dependencies: { '@offscreen/fixture': 'workspace:*' },
      }),
    );
    const declared = scanModuleGraph(root);
    assert.equal(
      declared.errors.some((item) => item.code === 'undeclared-production-import'),
      false,
    );
    const edge = declared.sourceEdges.find(
      (item) => item.fromPackage === '@offscreen/nested',
    );
    assert.equal(edge.toPackage, '@offscreen/fixture');
    assert.equal(edge.resolved, true);
    assert.equal(
      declared.declaredEdges.some(
        (item) =>
          item.from === '@offscreen/nested' && item.to === '@offscreen/fixture',
      ),
      true,
    );

    writeRepoFile(
      root,
      'packages/alias/package.json',
      JSON.stringify({ name: '@offscreen/fixture' }),
    );
    const duplicate = scanModuleGraph(root);
    assert.equal(duplicate.availability, 'unavailable');
    assert.equal(duplicate.errors[0].code, 'manifest-unreadable');
    assert.match(
      duplicate.errors[0].message,
      /duplicate package name @offscreen\/fixture/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
