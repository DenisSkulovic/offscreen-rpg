#!/usr/bin/env node
/**
 * DEV-07E-01 disposable qualification runner (Change worktree only).
 * No maintained source mutation; fixtures removed after Part 1 proof capture.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const changeDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(changeDir, '../../../../../../');
const selectedConfig = path.join(
  changeDir,
  'eslint.qualify-selected.config.mjs',
);
const presetsConfig = path.join(changeDir, 'eslint.qualify-presets.config.mjs');
const standardConfig = path.join(repoRoot, 'eslint.config.mjs');
const fixturesDir = path.join(changeDir, 'fixtures');

const SELECTED_RULES = new Set([
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-misused-promises',
  '@typescript-eslint/await-thenable',
  '@typescript-eslint/switch-exhaustiveness-check',
  '@typescript-eslint/only-throw-error',
]);

const PRODUCTION_GLOBS = [
  'packages/ai/models/src/**/*.ts',
  'packages/commerce/usage/src/**/*.ts',
  'packages/domain/story-play/src/**/*.ts',
  'apps/api/src/**/*.ts',
  'apps/worker/src/**/*.ts',
];

const WORKSPACE_BY_PREFIX = [
  ['packages/ai/models/src/', 'models'],
  ['packages/commerce/usage/src/', 'usage'],
  ['packages/domain/story-play/src/', 'story-play'],
  ['apps/api/src/', 'api'],
  ['apps/worker/src/', 'worker'],
];

function workspaceFor(filePath) {
  const norm = filePath.replace(/\\/g, '/');
  for (const [prefix, id] of WORKSPACE_BY_PREFIX) {
    if (norm.includes(prefix)) {
      return id;
    }
  }
  return 'unknown';
}

function readSourceExcerpt(absPath, line) {
  const lines = fs.readFileSync(absPath, 'utf8').split('\n');
  const idx = Math.max(0, line - 1);
  return (lines[idx] ?? '').trimEnd();
}

function runEslintJson(configPath, globs, { label } = {}) {
  const eslintArgs = [
    'exec',
    'eslint',
    '-c',
    configPath,
    '-f',
    'json',
    ...globs,
  ];
  const timePath = path.join(
    changeDir,
    `.time-${label ?? path.basename(configPath)}.txt`,
  );
  let stdout = '';
  let stderr = '';
  let exitCode = 0;
  try {
    stdout = execFileSync(
      '/usr/bin/time',
      ['-f', 'peak_rss_kb=%M\nwall_sec=%e', 'pnpm', ...eslintArgs],
      { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1024 * 1024 * 256 },
    );
  } catch (e) {
    exitCode = e.status ?? 1;
    stdout = String(e.stdout ?? '');
    stderr = String(e.stderr ?? '');
  }

  const timeMatch = stderr.match(/peak_rss_kb=(\d+)\nwall_sec=([\d.]+)/);
  const peakRssKb = timeMatch ? Number(timeMatch[1]) : undefined;
  const wallMs = timeMatch ? Number(timeMatch[2]) * 1000 : undefined;
  fs.writeFileSync(timePath, stderr);

  let results = [];
  try {
    const parsed = JSON.parse(stdout || '[]');
    results = Array.isArray(parsed) ? parsed : [];
  } catch {
    results = [];
  }
  return {
    exitCode,
    wallMs,
    peakRssKb,
    stderr,
    results,
  };
}

function flattenMessages(results) {
  const rows = [];
  const fatals = [];
  for (const file of results) {
    if (!file.filePath) {
      continue;
    }
    const rel = path.relative(repoRoot, file.filePath).replace(/\\/g, '/');
    for (const msg of file.messages ?? []) {
      if (msg.fatal) {
        fatals.push({
          file: rel,
          line: msg.line,
          message: msg.message,
          ruleId: msg.ruleId,
        });
      }
      if (msg.severity >= 1) {
        rows.push({
          file: rel,
          line: msg.line,
          column: msg.column,
          ruleId: msg.ruleId ?? '(parser)',
          severity: msg.severity === 2 ? 'error' : 'warning',
          message: msg.message,
          source: readSourceExcerpt(file.filePath, msg.line),
        });
      }
    }
  }
  return { rows, fatals };
}

function summarizeByRule(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = r.ruleId ?? '(null)';
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
}

function summarizeByWorkspaceAndRule(rows, ruleFilter) {
  const map = new Map();
  for (const r of rows) {
    if (ruleFilter && !ruleFilter.has(r.ruleId)) {
      continue;
    }
    const ws = workspaceFor(r.file);
    const key = `${ws}\0${r.ruleId}`;
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([k, count]) => {
      const [ws, rule] = k.split('\0');
      return { workspace: ws, ruleId: rule, count };
    })
    .sort(
      (a, b) => b.count - a.count || a.workspace.localeCompare(b.workspace),
    );
}

const FIXTURE_EXPECTATIONS = [
  {
    file: '01-floating-rejected-promise.ts',
    expectFail: true,
    rule: '@typescript-eslint/no-floating-promises',
  },
  {
    file: '02-void-unhandled-promise.ts',
    expectFail: true,
    rule: '@typescript-eslint/no-floating-promises',
  },
  { file: '03-handled-promise.ts', expectFail: false },
  {
    file: '04-misused-async-callback.ts',
    expectFail: true,
    rule: '@typescript-eslint/no-misused-promises',
  },
  {
    file: '05-await-non-thenable.ts',
    expectFail: true,
    rule: '@typescript-eslint/await-thenable',
  },
  {
    file: '06-switch-non-exhaustive.ts',
    expectFail: true,
    rule: '@typescript-eslint/switch-exhaustiveness-check',
  },
  {
    file: '07-throw-string.ts',
    expectFail: true,
    rule: '@typescript-eslint/only-throw-error',
  },
  { file: '08-throw-error.ts', expectFail: false },
];

function part1MechanismProof() {
  const globs = fs.readdirSync(fixturesDir).filter((f) => f.endsWith('.ts'));
  const fixturePaths = globs.map((f) => path.join(fixturesDir, f));
  const relGlobs = fixturePaths.map((p) =>
    path.relative(repoRoot, p).replace(/\\/g, '/'),
  );

  const run = runEslintJson(selectedConfig, relGlobs, { label: 'fixtures' });
  const { rows } = flattenMessages(run.results);
  const byFile = new Map();
  for (const r of rows) {
    const base = path.basename(r.file);
    if (!byFile.has(base)) {
      byFile.set(base, []);
    }
    byFile.get(base).push(r);
  }

  const cases = FIXTURE_EXPECTATIONS.map((exp) => {
    const findings = byFile.get(exp.file) ?? [];
    const matched = exp.rule
      ? findings.filter((f) => f.ruleId === exp.rule)
      : findings;
    const ok = exp.expectFail
      ? matched.length > 0
      : findings.filter((f) => SELECTED_RULES.has(f.ruleId)).length === 0;
    return { ...exp, ok, findings: matched };
  });

  return {
    wallMs: run.wallMs,
    peakRssKb: run.peakRssKb,
    allPass: cases.every((c) => c.ok),
    cases,
    stderr: run.stderr,
  };
}

function discoverTestFiles(packageRoots) {
  const tests = [];
  for (const root of packageRoots) {
    const abs = path.join(repoRoot, root);
    if (!fs.existsSync(abs)) {
      continue;
    }
    const walk = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          walk(p);
        } else if (ent.name.endsWith('.ts') && !ent.name.endsWith('.d.ts')) {
          const rel = path.relative(repoRoot, p).replace(/\\/g, '/');
          if (rel.includes('/test/') || rel.endsWith('.test.ts')) {
            tests.push(rel);
          }
        }
      }
    };
    walk(abs);
  }
  return tests.sort();
}

function globPatternToRegExp(pattern) {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '§§')
    .replace(/\*/g, '[^/]*')
    .replace(/§§/g, '.*');
  return new RegExp(`^${escaped}$`);
}

function fileMatchesInclude(fileRelFromRepo, tsconfigRelPath) {
  const abs = path.join(repoRoot, tsconfigRelPath);
  if (!fs.existsSync(abs)) {
    return false;
  }
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const includes = raw.include ?? ['**/*'];
  const relToTsconfig = path
    .relative(path.dirname(abs), path.join(repoRoot, fileRelFromRepo))
    .replace(/\\/g, '/');
  return includes.some((pattern) =>
    globPatternToRegExp(pattern).test(relToTsconfig),
  );
}

function listPackageTsconfigs(packageRoot) {
  const dir = path.join(repoRoot, packageRoot);
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('tsconfig') && name.endsWith('.json'))
    .map((name) => path.join(packageRoot, name).replace(/\\/g, '/'))
    .sort();
}

function projectServiceCoverageReport() {
  const packages = [
    { name: '@offscreen/models', root: 'packages/ai/models' },
    { name: '@offscreen/usage', root: 'packages/commerce/usage' },
    { name: '@offscreen/story-play', root: 'packages/domain/story-play' },
    { name: '@offscreen/api', root: 'apps/api' },
    { name: '@offscreen/worker', root: 'apps/worker' },
  ];

  const report = [];
  for (const pkg of packages) {
    const tsconfigs = listPackageTsconfigs(pkg.root);
    const mainTsconfig =
      tsconfigs.find((t) => t.endsWith('/tsconfig.json')) ?? null;
    const testTsconfigs = tsconfigs.filter((t) => t !== mainTsconfig);
    const allTests = discoverTestFiles([pkg.root]);
    const uncovered = allTests.filter(
      (testFile) => !tsconfigs.some((tc) => fileMatchesInclude(testFile, tc)),
    );
    report.push({
      package: pkg.name,
      mainTsconfig,
      namedTestTsconfigs: testTsconfigs,
      testFilesTotal: allTests.length,
      uncoveredByProjectServiceTsconfigs: uncovered,
    });
  }
  return report;
}

function renderInventory({ standard, typed, presets, selectedAdded }) {
  const lines = [];
  lines.push('# DEV-07E-01 | Additional typed-rule finding inventory');
  lines.push('');
  lines.push(
    'Production scopes only (`src/` trees). Standard = `eslint.config.mjs`. Typed = selected five rules + `projectService`.',
  );
  lines.push('');

  lines.push('## Additional findings (five selected rules)');
  lines.push('');
  if (selectedAdded.length === 0) {
    lines.push('None.');
  } else {
    const byRule = new Map();
    for (const r of selectedAdded) {
      if (!byRule.has(r.ruleId)) {
        byRule.set(r.ruleId, []);
      }
      byRule.get(r.ruleId).push(r);
    }
    for (const [rule, items] of [...byRule.entries()].sort((a, b) =>
      a[0].localeCompare(b[0]),
    )) {
      lines.push(`### ${rule} (${items.length})`);
      lines.push('');
      for (const r of items.sort(
        (a, b) => a.file.localeCompare(b.file) || a.line - b.line,
      )) {
        lines.push(`- \`${r.file}:${r.line}\` — \`${r.source}\``);
      }
      lines.push('');
    }
  }

  lines.push(
    '## Preset audit sample (strictTypeChecked + stylisticTypeChecked)',
  );
  lines.push('');
  lines.push('| Rule | Count |');
  lines.push('| --- | ---: |');
  for (const [rule, count] of summarizeByRule(presets.rows).slice(0, 40)) {
    lines.push(`| \`${rule}\` | ${count} |`);
  }
  lines.push('');
  lines.push('Full preset rows: see `PRESET-FINDINGS.json`.');
  lines.push('');

  lines.push('## Standard findings in scoped production source');
  lines.push('');
  lines.push('| Rule | Count |');
  lines.push('| --- | ---: |');
  for (const [rule, count] of summarizeByRule(standard.rows)) {
    lines.push(`| \`${rule}\` | ${count} |`);
  }

  return lines.join('\n');
}

function main() {
  const baselineSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();

  console.log('Part 1: mechanism proof…');
  const proof = part1MechanismProof();
  fs.writeFileSync(
    path.join(changeDir, 'MECHANISM-PROOF.json'),
    JSON.stringify(proof, null, 2),
  );

  if (!proof.allPass) {
    console.error(
      'Mechanism proof FAILED',
      proof.cases.filter((c) => !c.ok),
    );
    process.exitCode = 1;
    return;
  }

  console.log('Part 2: standard eslint…');
  const standard = runEslintJson(standardConfig, PRODUCTION_GLOBS, {
    label: 'standard',
  });
  console.log('Part 2: typed eslint (five rules)…');
  const typed = runEslintJson(selectedConfig, PRODUCTION_GLOBS, {
    label: 'typed-selected',
  });

  const standardFlat = flattenMessages(standard.results);
  const typedFlat = flattenMessages(typed.results);

  const standardKeys = new Set(
    standardFlat.rows.map(
      (r) => `${r.file}:${r.line}:${r.ruleId}:${r.message}`,
    ),
  );
  const selectedAdded = typedFlat.rows.filter(
    (r) =>
      SELECTED_RULES.has(r.ruleId) &&
      !standardKeys.has(`${r.file}:${r.line}:${r.ruleId}:${r.message}`),
  );

  console.log('Part 3: preset audit…');
  const presets = runEslintJson(presetsConfig, PRODUCTION_GLOBS, {
    label: 'typed-presets',
  });
  const presetsFlat = flattenMessages(presets.results);

  const coverage = projectServiceCoverageReport();

  const receipt = {
    change: 'DEV-07E-01',
    baselineSha,
    eslint: '10.10.0',
    typescriptEslint: '8.70.0',
    tsconfigRootDir: repoRoot,
    productionGlobs: PRODUCTION_GLOBS,
    mechanismProof: {
      pass: proof.allPass,
      wallMs: proof.wallMs,
      peakRssKb: proof.peakRssKb,
    },
    standard: {
      exitCode: standard.exitCode,
      wallMs: standard.wallMs,
      peakRssKb: standard.peakRssKb,
      errors: standardFlat.rows.filter((r) => r.severity === 'error').length,
      warnings: standardFlat.rows.filter((r) => r.severity === 'warning')
        .length,
      fatals: standardFlat.fatals,
      byRule: summarizeByRule(standardFlat.rows),
      byWorkspaceAndRule: summarizeByWorkspaceAndRule(standardFlat.rows),
    },
    typedSelected: {
      exitCode: typed.exitCode,
      wallMs: typed.wallMs,
      peakRssKb: typed.peakRssKb,
      errors: typedFlat.rows.filter((r) => r.severity === 'error').length,
      warnings: typedFlat.rows.filter((r) => r.severity === 'warning').length,
      fatals: typedFlat.fatals,
      additionalByRule: summarizeByRule(selectedAdded),
      additionalByWorkspaceAndRule: summarizeByWorkspaceAndRule(
        selectedAdded,
        SELECTED_RULES,
      ),
    },
    presetAudit: {
      exitCode: presets.exitCode,
      wallMs: presets.wallMs,
      peakRssKb: presets.peakRssKb,
      errors: presetsFlat.rows.filter((r) => r.severity === 'error').length,
      warnings: presetsFlat.rows.filter((r) => r.severity === 'warning').length,
      fatals: presetsFlat.fatals,
      byRule: summarizeByRule(presetsFlat.rows),
      byWorkspaceAndRule: summarizeByWorkspaceAndRule(presetsFlat.rows),
    },
    testProjectServiceCoverage: coverage,
  };

  fs.writeFileSync(
    path.join(changeDir, 'QUALIFICATION-RECEIPT.json'),
    JSON.stringify(receipt, null, 2),
  );
  fs.writeFileSync(
    path.join(changeDir, 'SELECTED-ADDITIONAL-FINDINGS.json'),
    JSON.stringify(selectedAdded, null, 2),
  );
  fs.writeFileSync(
    path.join(changeDir, 'PRESET-FINDINGS.json'),
    JSON.stringify(presetsFlat.rows, null, 2),
  );
  fs.writeFileSync(
    path.join(changeDir, 'STANDARD-FINDINGS.json'),
    JSON.stringify(standardFlat.rows, null, 2),
  );

  fs.writeFileSync(
    path.join(changeDir, 'INVENTORY.md'),
    renderInventory({
      standard: standardFlat,
      typed: typedFlat,
      presets: presetsFlat,
      selectedAdded,
    }),
  );

  console.log('Removing disposable fixtures…');
  for (const ent of fs.readdirSync(fixturesDir)) {
    if (ent === 'tsconfig.json' || ent.endsWith('.ts')) {
      fs.unlinkSync(path.join(fixturesDir, ent));
    }
  }
  fs.rmdirSync(fixturesDir);

  console.log('Done.', {
    selectedAdditional: selectedAdded.length,
    standardErrors: receipt.standard.errors,
    presetErrors: receipt.presetAudit.errors,
  });
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      'run-qualification.mjs',
    );

if (isDirectRun) {
  try {
    main();
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}
