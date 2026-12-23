// Specification tests of the coding-agent harness: each test names the .agents/REQUIREMENTS.md statements it proves.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { parse as parseYaml } from 'yaml';
import {
  ROOT,
  codeBlocks,
  inlineCode,
  linkedPages,
  openingLine,
} from '../../docs/test/pages.mjs';

const ENTRY_FILES = [
  'AGENTS.md',
  'CLAUDE.md',
  '.github/copilot-instructions.md',
];
const ADAPTER_ROOTS = ['.claude/', '.cursor/'];

/** Files of the harness under `prefix`, tracked or new but not ignored. */
function files(prefix) {
  return execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '--', prefix],
    { cwd: ROOT, encoding: 'utf8' },
  )
    .split('\n')
    .filter((file) => file && existsSync(path.join(ROOT, file)));
}

const markdown = (prefix) =>
  files(prefix).filter((file) => /\.mdc?$/.test(file));
const HARNESS_PAGES = [
  ...ENTRY_FILES,
  'CHATGPT.md',
  ...markdown('.agents/'),
  ...ADAPTER_ROOTS.flatMap(markdown),
];
const source = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const failures = (items, check) => items.filter((item) => !check(item));

function frontmatter(file) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source(file));
  return match ? parseYaml(match[1]) : null;
}

const SKILLS = readdirSync(path.join(ROOT, '.agents/skills'));
const LAYER_FILES = (layer) =>
  markdown(`.agents/${layer}/`).filter((file) => !file.endsWith('README.md'));

describe('Entry', () => {
  test('AH-1 AGENTS.md states test-driven development under its own heading and links its rule', () => {
    const section =
      /^## Test-driven development[^\n]*\n([\s\S]*?)(?=^## )/m.exec(
        source('AGENTS.md'),
      );
    assert.ok(section, 'AGENTS.md has no "## Test-driven development" heading');
    assert.match(
      section[1],
      /\(\.agents\/rules\/test-driven-development\.md[)#]/,
    );
    assert.ok(
      existsSync(path.join(ROOT, '.agents/rules/test-driven-development.md')),
    );
  });

  test('AH-1 AGENTS.md states reliance on runtime evidence under its own heading and links its rule', () => {
    const section = /^## Runtime evidence[^\n]*\n([\s\S]*?)(?=^## )/m.exec(
      source('AGENTS.md'),
    );
    assert.ok(section, 'AGENTS.md has no "## Runtime evidence" heading');
    assert.match(section[1], /\(\.agents\/rules\/runtime-evidence\.md[)#]/);
    assert.ok(existsSync(path.join(ROOT, '.agents/rules/runtime-evidence.md')));
  });

  test('AH-1 AGENTS.md states the service structure under its own heading and links its rule', () => {
    const section = /^## Service structure[^\n]*\n([\s\S]*?)(?=^## )/m.exec(
      source('AGENTS.md'),
    );
    assert.ok(section, 'AGENTS.md has no "## Service structure" heading');
    assert.match(section[1], /\(\.agents\/rules\/service-structure\.md[)#]/);
    assert.ok(
      existsSync(path.join(ROOT, '.agents/rules/service-structure.md')),
    );
  });

  test('AH-1 the service structure section names the service list each requirement set holds, and its rule defines it', () => {
    const section = /^## Service structure[^\n]*\n([\s\S]*?)(?=^## )/m.exec(
      source('AGENTS.md'),
    );
    assert.match(section?.[1] ?? '', /requirement set lists its services/);
    assert.match(
      source('.agents/rules/service-structure.md'),
      /^## The service list$/m,
    );
  });

  test('AH-1 the service structure section names the file list each requirement set holds, and its rule defines it', () => {
    const section = /^## Service structure[^\n]*\n([\s\S]*?)(?=^## )/m.exec(
      source('AGENTS.md'),
    );
    assert.match(section?.[1] ?? '', /requirement set[^.]* every file/);
    assert.match(
      source('.agents/rules/service-structure.md'),
      /^## The file list$/m,
    );
  });

  test('AH-1 AGENTS.md states that the rules stand above existing code, under its own heading', () => {
    assert.match(
      source('AGENTS.md'),
      /^## Rules stand above existing code[^\n]*\n\n\S/m,
    );
  });

  test('AH-2 every client receives AGENTS.md at session start', () => {
    assert.match(source('CLAUDE.md'), /^@AGENTS\.md$/m);
    assert.match(source('.github/copilot-instructions.md'), /AGENTS\.md/);
    assert.match(source('CHATGPT.md'), /AGENTS\.md/);
  });

  test('AH-3 every file under .agents/ is reachable from AGENTS.md', () => {
    const reached = new Set(['AGENTS.md']);
    for (const page of reached)
      for (const target of linkedPages(page))
        if (target.startsWith('.agents/')) reached.add(target);
    const unreachable = markdown('.agents/').filter(
      (file) => file.endsWith('.md') && !file.startsWith('.agents/test/'),
    );
    assert.deepEqual(
      failures(unreachable, (file) => reached.has(file)),
      [],
    );
  });

  test('AH-4 every relative link and heading anchor in the harness resolves', () => {
    const remark = path.join(ROOT, 'node_modules/.bin/remark');
    const targets = [...ENTRY_FILES, 'CHATGPT.md', '.agents', ...ADAPTER_ROOTS];
    const run = () =>
      execFileSync(
        remark,
        [...targets, '--frail', '--quiet', '--no-stdout', '--no-color'],
        { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' },
      );
    assert.doesNotThrow(run, (error) => assert.fail(error.stderr));
  });

  test('AH-5 every harness path named in a code span exists', () => {
    const missing = HARNESS_PAGES.flatMap((page) =>
      [...inlineCode(page), ...codeBlocks(page)]
        .flatMap(
          (node) =>
            node.value.match(/\.(?:agents|claude|cursor)\/[^\s`'")\]]+/g) ?? [],
        )
        .filter((ref) => !/[<>*{}$]/.test(ref))
        .map((ref) => ref.replace(/[.,:;]+$/, '').replace(/#.*$/, ''))
        .filter((ref) => !existsSync(path.join(ROOT, ref)))
        .map((ref) => `${page}: ${ref}`),
    );
    assert.deepEqual(missing, []);
  });

  test('AH-6 every pnpm script the harness names exists in the root package.json', () => {
    const { scripts } = JSON.parse(source('package.json'));
    const pnpmBuiltinScripts = new Set([
      'add',
      'audit',
      'config',
      'create',
      'dlx',
      'env',
      'exec',
      'fetch',
      'i',
      'import',
      'init',
      'install',
      'licenses',
      'link',
      'list',
      'ls',
      'outdated',
      'patch',
      'prune',
      'rebuild',
      'remove',
      'rm',
      'setup',
      'store',
      'unlink',
      'up',
      'update',
      'why',
    ]);
    const missing = HARNESS_PAGES.flatMap((page) =>
      [...codeBlocks(page), ...inlineCode(page)]
        .flatMap((node) =>
          [
            ...node.value.matchAll(
              /(?:^|[\s;&|(`])pnpm\s+(?:run\s+)?([^\s;&|)`]+)/gm,
            ),
          ].map((match) => match[1]),
        )
        .filter(
          (name) =>
            !name.startsWith('-') &&
            !name.startsWith('<') &&
            !pnpmBuiltinScripts.has(name) &&
            !(name in scripts),
        )
        .map((name) => `${page}: pnpm ${name}`),
    );
    assert.deepEqual(missing, []);
  });
});

describe('Layers', () => {
  test('AH-7 .agents/ holds only its index, HARNESS.md, this set, its tests and the four layers', () => {
    const allowed = new Set([
      'README.md',
      'HARNESS.md',
      'REQUIREMENTS.md',
      'test',
      'rules',
      'references',
      'skills',
      'knowledge',
    ]);
    const entries = new Set(
      files('.agents/').map((file) => file.split('/')[1]),
    );
    assert.deepEqual(
      [...entries].filter((entry) => !allowed.has(entry)),
      [],
    );
  });

  test('AH-9 every rule and reference opens with what it owns and does not own', () => {
    const pages = [...LAYER_FILES('rules'), ...LAYER_FILES('references')];
    assert.deepEqual(
      failures(pages, (page) =>
        /^\*\*Owns:\*\*[\s\S]*\*\*Does not own:\*\*/.test(openingLine(page)),
      ),
      [],
    );
  });

  test('AH-10 every knowledge guide opens with the roles and decisions it serves', () => {
    assert.deepEqual(
      failures(LAYER_FILES('knowledge'), (page) =>
        openingLine(page).startsWith('**For:**'),
      ),
      [],
    );
  });

  test('AH-11 the indexes list every rule, reference, skill and knowledge guide', () => {
    const indexed = new Set(linkedPages('.agents/README.md'));
    const knowledge = new Set(linkedPages('.agents/knowledge/README.md'));
    const missing = [
      ...[...LAYER_FILES('rules'), ...LAYER_FILES('references')].filter(
        (file) => !indexed.has(file),
      ),
      ...SKILLS.map((name) => `.agents/skills/${name}/SKILL.md`).filter(
        (file) => !indexed.has(file),
      ),
      ...LAYER_FILES('knowledge').filter((file) => !knowledge.has(file)),
    ];
    assert.deepEqual(missing, []);
  });
});

describe('Skills', () => {
  const specFields = new Set([
    'name',
    'description',
    'license',
    'compatibility',
    'metadata',
    'allowed-tools',
  ]);

  test('AH-15 every skill has a description of at most 1024 characters and only specification fields', () => {
    assert.deepEqual(
      failures(SKILLS, (name) => {
        const fields = frontmatter(`.agents/skills/${name}/SKILL.md`) ?? {};
        return (
          typeof fields.description === 'string' &&
          fields.description.trim().length > 0 &&
          fields.description.length <= 1024 &&
          Object.keys(fields).every((key) => specFields.has(key))
        );
      }),
      [],
    );
  });

  test('AH-18 every supporting file of a skill is linked from its SKILL.md', () => {
    const unlinked = SKILLS.flatMap((name) => {
      const folder = `.agents/skills/${name}/`;
      const linked = new Set(linkedPages(`${folder}SKILL.md`));
      return files(folder)
        .filter((file) => file !== `${folder}SKILL.md`)
        .filter((file) => !linked.has(file));
    });
    assert.deepEqual(unlinked, []);
  });

  test('AH-34 every SKILL.md is at most 500 lines', () => {
    assert.deepEqual(
      failures(
        SKILLS,
        (name) =>
          source(`.agents/skills/${name}/SKILL.md`).trimEnd().split('\n')
            .length <= 500,
      ),
      [],
    );
  });
});

describe('Client adapters', () => {
  test('AH-20 every skill has a Claude Code adapter with the same name and description, and no adapter lacks a skill', () => {
    const adapters = readdirSync(path.join(ROOT, '.claude/skills'));
    const mismatched = SKILLS.filter((name) => {
      const adapter = `.claude/skills/${name}/SKILL.md`;
      if (!existsSync(path.join(ROOT, adapter))) return true;
      const canonical = frontmatter(`.agents/skills/${name}/SKILL.md`);
      const thin = frontmatter(adapter);
      return (
        thin?.name !== canonical?.name ||
        thin?.description !== canonical?.description ||
        !source(adapter).includes(`.agents/skills/${name}/SKILL.md`)
      );
    });
    const orphaned = adapters.filter((name) => !SKILLS.includes(name));
    assert.deepEqual(
      { mismatched, orphaned },
      { mismatched: [], orphaned: [] },
    );
  });

  test('AH-21 no Cursor rule is always applied', () => {
    const rules = files('.cursor/rules/').filter((file) =>
      file.endsWith('.mdc'),
    );
    assert.deepEqual(
      failures(rules, (file) => frontmatter(file)?.alwaysApply !== true),
      [],
    );
  });

  const agentFiles = [
    ...markdown('.claude/agents/'),
    ...markdown('.cursor/agents/'),
  ];

  test('AH-22 every native agent is named as its file', () => {
    assert.deepEqual(
      failures(
        agentFiles,
        (file) => frontmatter(file)?.name === path.basename(file, '.md'),
      ),
      [],
    );
  });

  test("AH-23 every native agent's model is permitted by its client's model policy", () => {
    const require = createRequire(import.meta.url);
    const {
      verdictForModel,
    } = require('../../.cursor/hooks/model-budget-guard.cjs');
    const claudeModels = new Set(['haiku', 'sonnet', 'opus']);
    const refused = agentFiles.filter((file) => {
      const model = frontmatter(file)?.model;
      return file.startsWith('.claude/')
        ? !claudeModels.has(model)
        : verdictForModel(model, true) !== null;
    });
    assert.deepEqual(refused, []);
  });
});

describe('Invariants and bounds', () => {
  test('AH-29 no harness file records a commit SHA or an ISO date', () => {
    const found = HARNESS_PAGES.flatMap((page) =>
      [
        ...source(page).matchAll(/\b(?:[0-9a-f]{40}|20\d\d-[01]\d-[0-3]\d)\b/g),
      ].map((match) => `${page}: ${match[0]}`),
    );
    assert.deepEqual(found, []);
  });

  test('AH-31 the harness names the product Storyhand, not Offscreen RPG', () => {
    assert.deepEqual(
      failures(HARNESS_PAGES, (page) => !/Offscreen RPG/i.test(source(page))),
      [],
    );
  });

  test('AH-33 the files loaded at session start are at most 200 lines together', () => {
    const lines = ENTRY_FILES.reduce(
      (total, file) => total + source(file).trimEnd().split('\n').length,
      0,
    );
    assert.ok(lines <= 200, `${lines} lines`);
  });
});
