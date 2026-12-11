#!/usr/bin/env node
/**
 * DEV-07E-03 M01: genuine pre-activation ESLint evidence on planner baseline config.
 * Run only inside the isolated Change worktree. Restores candidate eslint.config.mjs on exit.
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const evidenceDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(evidenceDir, '../../../../../../');
const changeDir = path.dirname(evidenceDir);
const baselineSha = '5fd486a40bcbe2a140008461529abe91991c193d';
const reviewedCandidateSha = '3058cc7784e9458e3f416eca9b8431c58063407e';
const maintainedConfigPath = path.join(repoRoot, 'eslint.config.mjs');
const candidateBackupPath = path.join(
  evidenceDir,
  '.custody-candidate-eslint.config.mjs',
);
const selectedConfig = path.join(
  repoRoot,
  'work/changes/archive/2026-12/other/2026-12-09--dev-07e-01-native-type-aware-eslint/eslint.qualify-selected.config.mjs',
);

const PRODUCTION_GLOBS = [
  'packages/ai/models/src/**/*.ts',
  'packages/commerce/usage/src/**/*.ts',
  'packages/domain/story-play/src/**/*.ts',
  'apps/api/src/**/*.ts',
  'apps/worker/src/**/*.ts',
];

const SELECTED_RULES = new Set([
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-misused-promises',
  '@typescript-eslint/await-thenable',
  '@typescript-eslint/switch-exhaustiveness-check',
  '@typescript-eslint/only-throw-error',
]);

const FIVE_RULE_KEYS = [
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-misused-promises',
  '@typescript-eslint/await-thenable',
  '@typescript-eslint/switch-exhaustiveness-check',
  '@typescript-eslint/only-throw-error',
];

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function fileBytesMatch(a, b) {
  return crypto.timingSafeEqual(fs.readFileSync(a), fs.readFileSync(b));
}

let restored = false;

function restoreCandidateConfig() {
  if (restored) {
    return;
  }
  if (!fs.existsSync(candidateBackupPath)) {
    throw new Error(`Missing candidate backup at ${candidateBackupPath}`);
  }
  fs.copyFileSync(candidateBackupPath, maintainedConfigPath);
  restored = true;
}

function installBaselineConfig() {
  const baselineConfig = execFileSync(
    'git',
    ['show', `${baselineSha}:eslint.config.mjs`],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1024 * 1024 },
  );
  fs.writeFileSync(maintainedConfigPath, baselineConfig, 'utf8');
}

function runPrintConfigProbe(targetFile, outPath) {
  const stdout = execFileSync(
    'pnpm',
    ['exec', 'eslint', '--print-config', targetFile],
    { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1024 * 1024 * 8 },
  );
  const parsed = JSON.parse(stdout);
  const parserOptions = parsed.parserOptions ?? {};
  const rules = parsed.rules ?? {};
  const probe = {
    file: targetFile,
    projectService: parserOptions.projectService === true,
    tsconfigRootDir: parserOptions.tsconfigRootDir ?? null,
    selectedRules: Object.fromEntries(
      FIVE_RULE_KEYS.map((key) => [key, rules[key] ?? null]),
    ),
  };
  fs.writeFileSync(outPath, JSON.stringify(probe, null, 2) + '\n', 'utf8');
  return probe;
}

function runEslintJson(configPath, globs, { jsonOut, timeOut }) {
  const eslintArgs = [
    'exec',
    'eslint',
    '-c',
    configPath,
    '-f',
    'json',
    ...globs,
  ];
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
  fs.writeFileSync(jsonOut, stdout || '[]', 'utf8');
  const timeBody = [
    exitCode === 0
      ? 'Command exited with status 0'
      : 'Command exited with non-zero status ' + exitCode,
    stderr.trim(),
  ]
    .filter(Boolean)
    .join('\n');
  fs.writeFileSync(timeOut, timeBody + '\n', 'utf8');

  let results = [];
  try {
    results = JSON.parse(stdout || '[]');
  } catch {
    results = [];
  }
  return { exitCode, results, stderr };
}

function summarize(results) {
  const rows = [];
  const fatals = [];
  for (const file of results) {
    for (const msg of file.messages ?? []) {
      if (msg.fatal) {
        fatals.push(msg);
      }
      if (msg.severity >= 1) {
        rows.push({
          ruleId: msg.ruleId ?? '(parser)',
          severity: msg.severity,
        });
      }
    }
  }
  const errors = rows.filter((r) => r.severity === 2).length;
  const warnings = rows.filter((r) => r.severity === 1).length;
  const selected = rows.filter((r) => SELECTED_RULES.has(r.ruleId));
  const byRule = new Map();
  for (const r of rows) {
    byRule.set(r.ruleId, (byRule.get(r.ruleId) ?? 0) + 1);
  }
  return {
    files: results.length,
    errors,
    warnings,
    fatals: fatals.length,
    selectedCount: selected.length,
    selected: selected.map((r) => r.ruleId),
    byRule: Object.fromEntries(
      [...byRule.entries()].sort((a, b) => b[1] - a[1]),
    ),
  };
}

function main() {
  if (!fs.existsSync(selectedConfig)) {
    throw new Error(`Missing qualification config: ${selectedConfig}`);
  }

  const headSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  }).trim();
  if (headSha !== reviewedCandidateSha) {
    throw new Error(
      `Worktree HEAD ${headSha} does not match reviewed candidate ${reviewedCandidateSha}`,
    );
  }

  fs.copyFileSync(maintainedConfigPath, candidateBackupPath);
  const candidateSha256AtStart = sha256File(candidateBackupPath);
  const candidateGitBlob = execFileSync(
    'git',
    ['hash-object', maintainedConfigPath],
    {
      cwd: repoRoot,
      encoding: 'utf8',
    },
  ).trim();

  const trap = () => {
    try {
      restoreCandidateConfig();
    } catch (e) {
      console.error('TRAP restore failed:', e);
      process.exitCode = 1;
    }
  };
  process.on('exit', trap);
  process.on('SIGINT', () => {
    trap();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    trap();
    process.exit(143);
  });

  installBaselineConfig();
  const baselineProbe = runPrintConfigProbe(
    'apps/api/src/main.ts',
    path.join(evidenceDir, 'pre-baseline-print-config-probe.json'),
  );
  if (baselineProbe.projectService) {
    throw new Error(
      'Baseline print-config still shows projectService on apps/api/src/main.ts',
    );
  }
  for (const key of FIVE_RULE_KEYS) {
    if (baselineProbe.selectedRules[key] != null) {
      throw new Error(`Baseline print-config still shows selected rule ${key}`);
    }
  }

  const preStandard = runEslintJson(maintainedConfigPath, PRODUCTION_GLOBS, {
    jsonOut: path.join(evidenceDir, 'pre-standard.json'),
    timeOut: path.join(evidenceDir, 'pre-standard.time.txt'),
  });
  const preTyped = runEslintJson(selectedConfig, PRODUCTION_GLOBS, {
    jsonOut: path.join(evidenceDir, 'pre-typed-selected.json'),
    timeOut: path.join(evidenceDir, 'pre-typed-selected.time.txt'),
  });

  restoreCandidateConfig();
  if (!fileBytesMatch(candidateBackupPath, maintainedConfigPath)) {
    throw new Error(
      'Restored eslint.config.mjs does not byte-match candidate backup',
    );
  }
  const candidateSha256AfterRestore = sha256File(maintainedConfigPath);

  const preStandardSummary = summarize(preStandard.results);
  const preTypedSummary = summarize(preTyped.results);

  if (preTypedSummary.selectedCount !== 0) {
    throw new Error(
      `Typed qualification reports ${preTypedSummary.selectedCount} selected-rule findings (expected 0)`,
    );
  }
  if (preTypedSummary.fatals !== 0) {
    throw new Error(
      `Typed qualification reports ${preTypedSummary.fatals} fatals`,
    );
  }

  const provenance = {
    baselineSha,
    reviewedCandidateSha,
    candidateEslintConfigSha256: candidateSha256AtStart,
    candidateEslintConfigGitBlobAtCustody: candidateGitBlob,
    candidateRestoredSha256: candidateSha256AfterRestore,
    supersededEvidenceBlobSha: '8aad1b7c546d77f6b0c1f786772d409fd59ab242',
    correctionNotes: [
      'Original pre-activation JSON used 145 production files on planner baseline config before permanent activation.',
      'First full 244-file glob correction reused post-activation maintained eslint.config.mjs, so pre-standard.json, pre-typed-selected.json and post-standard.json were identical blobs.',
      'This run substitutes planner-baseline eslint.config.mjs only for genuine pre-activation measurement, then restores the reviewed candidate bytes.',
    ],
    baselinePrintConfigProbe: baselineProbe,
    preActivation: {
      standard: { exit: preStandard.exitCode, ...preStandardSummary },
      qualifySelected: { exit: preTyped.exitCode, ...preTypedSummary },
    },
    preBlobShas: {
      preStandard: execFileSync(
        'git',
        ['hash-object', path.join(evidenceDir, 'pre-standard.json')],
        {
          cwd: repoRoot,
          encoding: 'utf8',
        },
      ).trim(),
      preTypedSelected: execFileSync(
        'git',
        ['hash-object', path.join(evidenceDir, 'pre-typed-selected.json')],
        { cwd: repoRoot, encoding: 'utf8' },
      ).trim(),
    },
  };

  fs.writeFileSync(
    path.join(evidenceDir, 'BASELINE-RECOVERY-PROVENANCE.json'),
    JSON.stringify(provenance, null, 2) + '\n',
    'utf8',
  );

  console.log(JSON.stringify(provenance, null, 2));
}

main();
