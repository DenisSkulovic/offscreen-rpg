// Specification tests of the coding-agent harness: each test names the .agents/REQUIREMENTS.md statements it proves.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { verdictForModel } from '../../.cursor/hooks/model-budget-guard.ts';
import { type Part, partOf, skillPart } from '../tools/parts.ts';
import {
  ROOT,
  brokenLinks,
  codeBlocks,
  headings,
  inlineCode,
  linkUrls,
  linkedPages,
  missingScripts,
  openingLine,
} from '../../docs/test/pages.ts';

const ENTRY_FILES = [
  'AGENTS.md',
  'CLAUDE.md',
  '.github/copilot-instructions.md',
  '.agents/project/PROJECT.md',
];
const ADAPTER_ROOTS = ['.claude/', '.cursor/'];

/** Files of the harness under `prefix`, tracked or new but not ignored. */
function files(prefix: string): string[] {
  return execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '--', prefix],
    { cwd: ROOT, encoding: 'utf8' },
  )
    .split('\n')
    .filter((file) => file && existsSync(path.join(ROOT, file)));
}

const markdown = (prefix: string): string[] =>
  files(prefix).filter((file) => /\.mdc?$/.test(file));
const HARNESS_PAGES = [
  ...ENTRY_FILES,
  'CHATGPT.md',
  ...markdown('.agents/'),
  ...ADAPTER_ROOTS.flatMap(markdown),
];
const source = (file: string): string =>
  readFileSync(path.join(ROOT, file), 'utf8');
const failures = (
  items: readonly string[],
  check: (item: string) => boolean,
): string[] => items.filter((item) => !check(item));
const linesOf = (text: string): number => text.trimEnd().split('\n').length;

const frontmatterSchema = z.record(z.string(), z.unknown());
/** The fields between the `---` lines a page starts with; none without them. */
function frontmatter(file: string): z.infer<typeof frontmatterSchema> {
  const [, yaml] = /^---\n([\s\S]*?)\n---\n/.exec(source(file)) ?? [];
  return frontmatterSchema.parse(yaml === undefined ? {} : parseYaml(yaml));
}

const PROJECT_PAGE = '.agents/project/PROJECT.md';
const PROJECT_HEADINGS = [
  'Name and purpose',
  'Places',
  'Commands',
  'Tracker',
  'Sensitive areas',
  'Stacks',
  'What to load',
  'Optional parts',
  'Replaced rules',
  'Product words',
  'Core version',
];
const SKILLS = readdirSync(path.join(ROOT, '.agents/skills'));
const layerFiles = (layer: string): string[] =>
  markdown(`.agents/${layer}/`).filter((file) => !file.endsWith('README.md'));

describe('Entry', () => {
  /** The text of AGENTS.md under the first heading that starts so. */
  const sectionOf = (heading: string): string | undefined =>
    new RegExp(`^${heading}[^\\n]*\\n([\\s\\S]*?)(?=^## )`, 'm').exec(
      source('AGENTS.md'),
    )?.[1];

  test.each([
    [
      'test-driven development',
      '## Test-driven development',
      'test-driven-development.md',
    ],
    [
      'reliance on runtime evidence',
      '## Runtime evidence',
      'runtime-evidence.md',
    ],
    ['the service structure', '## Service structure', 'service-structure.md'],
    ['the construction rules', '## Before you change code', 'construction.md'],
  ])(
    'AH-1 AGENTS.md states %s under its own heading and links its rule',
    (_, heading, rule) => {
      const section = sectionOf(heading);
      assert.ok(section, `AGENTS.md has no "${heading}" heading`);
      assert.match(section, new RegExp(`\\(\\.agents/rules/${rule}[)#]`));
      assert.ok(existsSync(path.join(ROOT, '.agents/rules', rule)));
    },
  );

  test('AH-1 the service structure section names the service list each requirement set holds, and its rule defines it', () => {
    assert.match(
      sectionOf('## Service structure') ?? '',
      /requirement set lists its services/,
    );
    assert.match(
      source('.agents/rules/service-structure.md'),
      /^## The service list$/m,
    );
  });

  test('AH-1 the service structure section names the folder list each requirement set holds, and its rule defines it', () => {
    assert.match(
      sectionOf('## Service structure') ?? '',
      /requirement set[^.]* every folder/,
    );
    assert.match(
      source('.agents/rules/service-structure.md'),
      /^## The folder list$/m,
    );
  });

  test('AH-38 AGENTS.md states that the rules stand above existing code, under its own heading', () => {
    assert.match(
      source('AGENTS.md'),
      /^## Rules stand above existing code[^\n]*\n\n\S/m,
    );
  });

  test('AH-36 AGENTS.md states the standard of precision under its own heading and links its rule', () => {
    assert.match(
      sectionOf('## Built like a microwave') ?? '',
      /\(\.agents\/rules\/engineering-precision\.md[)#]/,
    );
  });

  test('AH-36 the precision rule names an owner and a check for the format of every kind of artifact', () => {
    const file = '.agents/rules/engineering-precision.md';
    assert.ok(existsSync(path.join(ROOT, file)), `${file} does not exist`);
    const index = source(file)
      .split(/^## /m)
      .find((section) => section.startsWith('The one format of each artifact'));
    const rows = (index?.match(/^\|.*\|$/gm) ?? [])
      .slice(2)
      .map((row) => row.split('|').map((cell) => cell.trim()));
    assert.ok(rows.length > 0, 'the index has no rows');
    assert.deepEqual(
      rows.filter(
        ([, artifact, owner, check]) =>
          !artifact || !/\]\([^)]+\)/.test(owner ?? '') || !check,
      ),
      [],
    );
  });

  test('AH-37 AGENTS.md links the pull request rule, and the template has the headings the rule names', () => {
    const rule = '.agents/rules/pull-requests.md';
    const template = '.github/pull_request_template.md';
    assert.ok(linkedPages('AGENTS.md').includes(rule), `no link to ${rule}`);
    const description = source(rule)
      .split(/^## /m)
      .find((section) => section.startsWith('The description'));
    const named = [
      ...(description ?? '').matchAll(/^\| \*\*([^*]+)\*\* /gm),
    ].map((match) => match[1]);
    assert.ok(named.length > 0, 'the rule names no headings');
    assert.deepEqual(
      [...source(template).matchAll(/^## (.+)$/gm)].map((match) => match[1]),
      named,
    );
  });

  test('AH-44 AGENTS.md links the GitHub issues rule, and the template has the headings the rule names', () => {
    const rule = '.agents/rules/github-issues.md';
    const template = '.github/ISSUE_TEMPLATE/work-item.md';
    assert.ok(linkedPages('AGENTS.md').includes(rule), `no link to ${rule}`);
    const text = source(rule)
      .split(/^## /m)
      .find((section) => section.startsWith('How an issue is written'));
    const named = [...(text ?? '').matchAll(/^\| \*\*([^*]+)\*\* /gm)].map(
      (match) => match[1],
    );
    assert.ok(named.length > 0, 'the rule names no headings');
    assert.deepEqual(
      [...source(template).matchAll(/^## (.+)$/gm)].map((match) => match[1]),
      named,
    );
  });

  test('AH-47 AGENTS.md links the feature request reference, whose steps each name who does them', () => {
    const page = '.agents/references/feature-requests.md';
    assert.ok(linkedPages('AGENTS.md').includes(page), `no link to ${page}`);
    const text = source(page)
      .split(/^## /m)
      .find((section) => section.startsWith('The steps'));
    const steps = [...(text ?? '').matchAll(/^\| (\d+)\. [^|]+\| ([^|]*)\|/gm)];
    assert.deepEqual(
      steps.map((step) => Number(step[1])),
      steps.map((_, index) => index + 1),
    );
    assert.ok(steps.length > 0, 'the page names no steps');
    assert.deepEqual(
      steps.filter(
        (step) => !/owner|tech lead|reviewer|developer/i.test(step[2] ?? ''),
      ),
      [],
    );
  });

  test('AH-45 the issues rule names the columns of the board, and no page names a label for them', () => {
    const table = source('.agents/rules/github-issues.md')
      .split(/^## /m)
      .find((section) => section.startsWith('The board'));
    assert.deepEqual(
      [...(table ?? '').matchAll(/^\| \*\*([^*]+)\*\* /gm)].map(
        (match) => match[1],
      ),
      ['Backlog', 'Next', 'In progress', 'Waiting for you', 'Done'],
    );
    const pages = execFileSync('git', ['ls-files', '*.md'], {
      cwd: ROOT,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
    assert.deepEqual(
      pages.filter((page) =>
        /label(?:s|%3A|:)?[ [`]*(?:selected|later)\b/i.test(source(page)),
      ),
      [],
    );
  });

  test('AH-2 every client is led to AGENTS.md', () => {
    assert.match(source('CLAUDE.md'), /^@AGENTS\.md$/m);
    assert.match(source('.github/copilot-instructions.md'), /AGENTS\.md/);
    assert.match(source('CHATGPT.md'), /AGENTS\.md/);
  });

  test('AH-3 every file under .agents/ is reachable from AGENTS.md', () => {
    const reached = new Set(['AGENTS.md']);
    for (const page of reached) {
      for (const target of linkedPages(page)) {
        if (target.startsWith('.agents/')) {
          reached.add(target);
        }
      }
    }
    const unreachable = markdown('.agents/').filter(
      (file) => file.endsWith('.md') && !file.startsWith('.agents/test/'),
    );
    assert.deepEqual(
      failures(unreachable, (file) => reached.has(file)),
      [],
    );
  });

  test('AH-4 every relative link and heading anchor in the harness resolves', async () => {
    const targets = [...ENTRY_FILES, 'CHATGPT.md', '.agents', ...ADAPTER_ROOTS];
    assert.equal(await brokenLinks(...targets), '');
  });

  test('AH-4 every harness path named in a code span exists', () => {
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

  test('AH-4 every pnpm script the harness names exists in the root package.json', () => {
    const missing = missingScripts(HARNESS_PAGES).filter(
      (call) => !call.includes(': pnpm <'),
    );
    assert.deepEqual(missing, []);
  });
});

describe('Layers', () => {
  test('AH-7 .agents/ holds only its index, HARNESS.md, this set, its tests and tools, the four layers, the stacks and the project', () => {
    const allowed = new Set([
      'README.md',
      'HARNESS.md',
      'REQUIREMENTS.md',
      'test',
      'tools',
      'rules',
      'references',
      'skills',
      'knowledge',
      'stacks',
      'project',
    ]);
    const entries = new Set(
      files('.agents/').map((file) => file.split('/')[1] ?? ''),
    );
    assert.deepEqual(
      [...entries].filter((entry) => !allowed.has(entry)),
      [],
    );
  });

  test('AH-9 every rule and reference opens with what it owns and does not own', () => {
    const pages = [
      ...layerFiles('rules'),
      ...layerFiles('references'),
      ...layerFiles('stacks'),
      ...layerFiles('project').filter((page) => page !== PROJECT_PAGE),
    ];
    assert.deepEqual(
      failures(pages, (page) =>
        /^\*\*Owns:\*\*[\s\S]*\*\*Does not own:\*\*/.test(openingLine(page)),
      ),
      [],
    );
  });

  test('AH-10 every knowledge guide opens with the roles and decisions it serves', () => {
    assert.deepEqual(
      failures(layerFiles('knowledge'), (page) =>
        openingLine(page).startsWith('**For:**'),
      ),
      [],
    );
  });

  test('AH-3 the indexes list every rule, reference, skill and knowledge guide', () => {
    const indexed = new Set(linkedPages('.agents/README.md'));
    const knowledge = new Set(linkedPages('.agents/knowledge/README.md'));
    const missing = [
      ...[...layerFiles('rules'), ...layerFiles('references')].filter(
        (file) => !indexed.has(file),
      ),
      ...SKILLS.filter((name) => skillPart(name) === 'core')
        .map((name) => `.agents/skills/${name}/SKILL.md`)
        .filter((file) => !indexed.has(file)),
      ...layerFiles('knowledge').filter((file) => !knowledge.has(file)),
    ];
    assert.deepEqual(missing, []);
  });
});

describe('Core, stacks and project', () => {
  const filesOf = (...parts: readonly Part[]): string[] =>
    files('.').filter((file) => parts.includes(partOf(file)));
  const pagesOf = (part: Part): string[] =>
    filesOf(part).filter((file) => /\.mdc?$/.test(file));
  const slug = (heading: string): string =>
    heading.toLowerCase().replaceAll(' ', '-');
  const projectSection = (heading: string): string => {
    assert.ok(existsSync(path.join(ROOT, PROJECT_PAGE)), 'no project page');
    const text = source(PROJECT_PAGE)
      .split(/^## /m)
      .find((section) => section.startsWith(`${heading}\n`));
    assert.ok(text, `the project page has no heading ${heading}`);
    return text;
  };
  /** The links of a page into the repository that its part may not have. */
  const strayLinks = (page: string, allowed: readonly Part[]): string[] =>
    linkUrls(page)
      .filter((url) => !/^(?:[a-z]+:|#)/i.test(url))
      .filter((url) => {
        const [target = '', anchor] = url.split('#');
        const file = path.posix.join(path.posix.dirname(page), target);
        return file === PROJECT_PAGE
          ? anchor !== undefined && !PROJECT_HEADINGS.map(slug).includes(anchor)
          : !allowed.includes(partOf(file));
      })
      .map((url) => `${page}: ${url}`);

  test('AH-48 every link of a core file leads to core or to a heading of the project page', () => {
    assert.deepEqual(
      pagesOf('core').flatMap((page) => strayLinks(page, ['core'])),
      [],
    );
  });

  test('AH-49 every link of a stack file leads to core, a stack or the project page', () => {
    assert.deepEqual(
      pagesOf('stack').flatMap((page) => strayLinks(page, ['core', 'stack'])),
      [],
    );
  });

  test('AH-58 no core page names a command or a source path', () => {
    assert.deepEqual(
      pagesOf('core').flatMap((page) =>
        [...inlineCode(page), ...codeBlocks(page)]
          .flatMap(
            ({ value }) =>
              value.match(
                /(?<![\w-])pnpm [\w:-]+|(?<![\w./-])(?:packages|apps|infra|tools|scripts)\/[^\s]*/g,
              ) ?? [],
          )
          .map((found) => `${page}: ${found}`),
      ),
      [],
    );
  });

  test.each([PROJECT_PAGE, '.agents/tools/project-page.md'])(
    'AH-50 %s has the headings of a project page in order',
    (page) => {
      assert.ok(existsSync(path.join(ROOT, page)), `no ${page}`);
      assert.deepEqual(headings(page), PROJECT_HEADINGS);
    },
  );

  test('AH-51 no core or stack file has a product word', () => {
    const words = [
      ...projectSection('Product words').matchAll(/`([^`]+)`/g),
    ].map((match) => (match[1] ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    assert.ok(words.length > 0, 'the page lists no product words');
    const word = new RegExp(`(?<![a-z])(?:${words.join('|')})(?![a-z])`, 'gi');
    assert.deepEqual(
      filesOf('core', 'stack').flatMap((file) =>
        [...source(file).matchAll(word)].map((match) => `${file}: ${match[0]}`),
      ),
      [],
    );
  });

  test('AH-52 the project page leads to every stack and project file', () => {
    projectSection('Stacks');
    const reached = new Set([PROJECT_PAGE]);
    for (const page of reached) {
      for (const target of linkedPages(page)) {
        if (/^\.agents\/(?:stacks|project)\//.test(target)) {
          reached.add(target);
        }
      }
    }
    assert.deepEqual(
      [...markdown('.agents/stacks/'), ...markdown('.agents/project/')].filter(
        (file) => !reached.has(file),
      ),
      [],
    );
  });

  test('AH-53 each replaced rule stands with the rule that replaces it and the reason', () => {
    const [, ...lines] = projectSection('Replaced rules').trim().split(/\n+/);
    const rows = lines
      .filter((line) => line.startsWith('|'))
      .slice(2)
      .map((line) => line.split('|').map((cell) => cell.trim()));
    assert.ok(
      rows.length > 0 || lines.join('') === 'None.',
      'neither None. nor a table',
    );
    assert.deepEqual(
      rows.filter(
        ([, replaced = '', own = '', reason = '']) =>
          !/\]\(\.\.\/(?!project\/)[^)]+\)/.test(replaced) ||
          !/\]\((?!\.\.\/)[^):]+\)/.test(own) ||
          reason === '',
      ),
      [],
    );
    assert.match(
      /^## Start\n[\s\S]*?^1\. (.*)$/m.exec(source('AGENTS.md'))?.[1] ?? '',
      /\(\.agents\/project\/PROJECT\.md#replaced-rules\)/,
    );
  });

  test('AH-59 the project page replaces nothing that always holds', () => {
    assert.doesNotMatch(
      projectSection('Replaced rules'),
      /AGENTS\.md|test-driven-development\.md|review-policy\.md|decision-rights\.md/,
    );
  });

  test('AH-54 the project page says which optional parts are used', () => {
    const text = projectSection('Optional parts');
    assert.deepEqual(
      [
        'Board',
        'Goals and values',
        'Milestones',
        'Work sessions',
        'Epics',
      ].filter(
        (part) =>
          !new RegExp(`^\\| ${part} +\\| (?:yes|no) +\\|`, 'm').test(text),
      ),
      [],
    );
  });

  test('AH-56 a skill that needs a stack or this project names that part', () => {
    const parts = [
      'core',
      'project',
      ...files('.agents/stacks/').map((file) => file.split('/')[2]),
    ];
    assert.deepEqual(
      SKILLS.filter(
        (name) =>
          !parts.includes(skillPart(name)) ||
          (skillPart(name) === 'core' &&
            markdown(`.agents/skills/${name}/`).some(
              (page) => strayLinks(page, ['core']).length > 0,
            )),
      ),
      [],
    );
  });

  test('AH-57 every client is led to the project page', () => {
    assert.match(source('CLAUDE.md'), /^@\.agents\/project\/PROJECT\.md$/m);
    const [, start = ''] =
      /^## Start\n([\s\S]*?)(?=^## )/m.exec(source('AGENTS.md')) ?? [];
    assert.match(
      /^1\. .*$/m.exec(start)?.[0] ?? '',
      /\(\.agents\/project\/PROJECT\.md[)#]/,
    );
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
        const fields = frontmatter(`.agents/skills/${name}/SKILL.md`);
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
        (name) => linesOf(source(`.agents/skills/${name}/SKILL.md`)) <= 500,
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
      if (!existsSync(path.join(ROOT, adapter))) {
        return true;
      }
      const canonical = frontmatter(`.agents/skills/${name}/SKILL.md`);
      const thin = frontmatter(adapter);
      return (
        thin.name !== canonical.name ||
        thin.description !== canonical.description ||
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
      failures(rules, (file) => frontmatter(file).alwaysApply !== true),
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
        (file) => frontmatter(file).name === path.basename(file, '.md'),
      ),
      [],
    );
  });

  test("AH-23 every native agent's model is permitted by its client's model policy", () => {
    const claudeModels = new Set<unknown>(['haiku', 'sonnet', 'opus']);
    const refused = agentFiles.filter((file) => {
      const model = frontmatter(file).model;
      return file.startsWith('.claude/')
        ? !claudeModels.has(model)
        : verdictForModel(model, true) !== null;
    });
    assert.deepEqual(refused, []);
  });
});

describe('Invariants and bounds', () => {
  test('AH-32 no harness file records a commit SHA or an ISO date', () => {
    /** The project page may name the commit that core was copied from. */
    const withoutCoreVersion = (page: string): string =>
      page === PROJECT_PAGE
        ? (source(page).split(/^## Core version$/m)[0] ?? '')
        : source(page);
    const found = HARNESS_PAGES.flatMap((page) =>
      [
        ...withoutCoreVersion(page).matchAll(
          /\b(?:[0-9a-f]{40}|20\d\d-[01]\d-[0-3]\d)\b/g,
        ),
      ].map((match) => `${page}: ${match[0]}`),
    );
    assert.deepEqual(found, []);
  });

  test('AH-31 the harness does not use an earlier name that the project page lists', () => {
    const sentence =
      /Earlier names?\b[^\n]*?`\.(?=\s)/.exec(source(PROJECT_PAGE))?.[0] ?? '';
    const earlier = [...sentence.matchAll(/`([^`]+)`/g)].map((match) =>
      (match[1] ?? '').toLowerCase(),
    );
    assert.equal(
      earlier.length > 0,
      /earlier name/i.test(source(PROJECT_PAGE)),
      'the project page speaks of an earlier name and lists none',
    );
    assert.deepEqual(
      failures(HARNESS_PAGES, (page) => {
        const text = source(page).replace(sentence, '').toLowerCase();
        return !earlier.some((name) => text.includes(name));
      }),
      [],
    );
  });

  test('AH-33 the files loaded at session start are at most 200 lines together', () => {
    const lines = ENTRY_FILES.reduce(
      (total, file) => total + linesOf(source(file)),
      0,
    );
    assert.ok(lines <= 200, `${String(lines)} lines`);
  });
});
