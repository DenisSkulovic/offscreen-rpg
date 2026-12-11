// Specification tests of the documentation tree: each test names the docs/REQUIREMENTS.md statements it proves.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROOT,
  codeBlocks,
  headings,
  inlineCode,
  isRouter,
  lastLine,
  linkUrls,
  linkedPages,
  openingLine,
  pages,
  plainText,
  read,
  section,
  trackedFiles,
} from './pages.mjs';

const REQUIREMENT_SET_HEADINGS = [
  'Purpose',
  'Required behavior',
  'Owned data',
  'Invariants',
  'Bounds',
  'Best effort',
  'Not required',
];
const AREAS = [
  'product',
  'system',
  'architecture',
  'decisions',
  'guides',
  'runbooks',
];

const typed = (prefix) => pages(prefix).filter((page) => !isRouter(page));
const inOrder = (actual, allowed) =>
  actual.every(
    (title, index) =>
      index === 0 ||
      allowed.indexOf(title) > allowed.indexOf(actual[index - 1]),
  );
const failures = (items, check) => items.filter((item) => !check(item));
const usesRequirementSetHeadings = (page) =>
  headings(page).every((title) => REQUIREMENT_SET_HEADINGS.includes(title)) &&
  inOrder(headings(page), REQUIREMENT_SET_HEADINGS);

describe('Navigation', () => {
  test('DOC-1 every page is reachable from docs/README.md', () => {
    const reached = new Set(['docs/README.md']);
    for (const page of reached)
      for (const target of linkedPages(page))
        if (target.startsWith('docs/')) reached.add(target);
    assert.deepEqual(
      failures(pages(), (page) => reached.has(page)),
      [],
    );
  });

  test('DOC-2 every relative link and heading anchor resolves', () => {
    const remark = path.join(ROOT, 'node_modules/.bin/remark');
    const run = () =>
      execFileSync(
        remark,
        ['docs', '--frail', '--quiet', '--no-stdout', '--no-color'],
        { cwd: ROOT, encoding: 'utf8', stdio: 'pipe' },
      );
    assert.doesNotThrow(run, (error) => assert.fail(error.stderr));
  });

  test('DOC-3 docs/README.md links each area router and this set', () => {
    const linked = linkedPages('docs/README.md');
    const expected = [
      ...AREAS.map((area) => `docs/${area}/README.md`),
      'docs/REQUIREMENTS.md',
    ];
    assert.deepEqual(
      failures(expected, (page) => linked.includes(page)),
      [],
    );
  });

  test('DOC-4 docs/ holds only its router, this set, its tests and the six areas', () => {
    const allowed = new Set(['README.md', 'REQUIREMENTS.md', 'test', ...AREAS]);
    const entries = new Set(trackedFiles().map((file) => file.split('/')[1]));
    assert.deepEqual(
      [...entries].filter((entry) => !allowed.has(entry)),
      [],
    );
  });

  for (const area of AREAS) {
    test(`DOC-5 the ${area} router links every page of its area`, () => {
      const linked = linkedPages(`docs/${area}/README.md`);
      assert.deepEqual(
        failures(typed(`docs/${area}/`), (page) => linked.includes(page)),
        [],
      );
    });
  }
});

describe('Every page', () => {
  const OPENING = {
    'product and system': [
      /^docs\/(product|system)\//,
      /^\*\*Type:\*\* [^*]+\. \*\*Owns:\*\* .+ \*\*Does not own:\*\* .+/s,
    ],
    architecture: [
      /^docs\/architecture\//,
      /^\*\*Type:\*\* [^*]+ view( \([^)]+\))?\. \*\*Concern:\*\* .+/s,
    ],
    runbook: [
      /^docs\/runbooks\//,
      /^\*\*Type:\*\* runbook\. \*\*Environment:\*\* \[[^\]]+\]\([^)]+\)\. \*\*Trigger:\*\* .+/s,
    ],
    guide: [
      /^docs\/guides\//,
      /^\*\*Type:\*\* guide\. \*\*Task:\*\* .+\. \*\*Reader:\*\* .+/s,
    ],
  };

  for (const [kind, [area, form]] of Object.entries(OPENING)) {
    test(`DOC-7 every ${kind} page opens with the opening line of its kind`, () => {
      const inArea = typed('docs/').filter((page) => area.test(page));
      assert.deepEqual(
        failures(inArea, (page) => form.test(openingLine(page))),
        [],
      );
    });
  }

  test('DOC-9 every reference to another Markdown page is a link, not code', () => {
    const resolves = (page, value) =>
      [path.posix.dirname(page), '.'].some((base) =>
        existsSync(path.join(ROOT, base, value.split('#')[0])),
      );
    const references = pages().flatMap((page) =>
      inlineCode(page)
        .map((node) => node.value)
        .filter(
          (value) =>
            /^[\w./-]+\.md(#[\w-]+)?$/.test(value) &&
            !['README.md', 'REQUIREMENTS.md', 'CONTRACT.md'].includes(value) &&
            resolves(page, value),
        )
        .map((value) => `${page}: ${value}`),
    );
    assert.deepEqual(references, []);
  });

  const forbidden = (url) =>
    /(^|\/)(work|evidence|research)\//.test(url) ||
    /\/blob\/[0-9a-f]{40}\//.test(url);
  const sourceOf = (page, node) =>
    read(page).source.slice(
      node.position.start.offset,
      node.position.end.offset,
    );
  const allowedBlocks = (page) => {
    const blocks = read(page).tree.children;
    if (page.startsWith('docs/decisions/') && !isRouter(page))
      return section(page, 'Context');
    if (page === 'docs/architecture/risks-and-debt.md') return blocks;
    if (page.startsWith('docs/architecture/'))
      return blocks.filter((node) =>
        /_Target_|\*Target\*/.test(sourceOf(page, node)),
      );
    if (page.startsWith('docs/runbooks/') && !isRouter(page))
      return blocks.slice(-1);
    return [];
  };
  const stray = (page) => {
    const allowed = new Set(linkUrls(page, allowedBlocks(page)));
    return linkUrls(page)
      .filter((url) => forbidden(url) && !allowed.has(url))
      .map((url) => `${page}: ${url}`);
  };
  const isRecord = (page) =>
    page.startsWith('docs/decisions/') && !isRouter(page);

  test('DOC-10 work, evidence, research and SHA-pinned links appear only where the type requires them', () => {
    assert.deepEqual(
      pages()
        .filter((page) => !isRecord(page))
        .flatMap(stray),
      [],
    );
  });

  test(
    'DOC-10 decision records link work, evidence, research and SHA-pinned revisions only from their Context',
    { todo: 'DOC-10 (not built): 0001 and 0002' },
    () => {
      assert.deepEqual(pages().filter(isRecord).flatMap(stray), []);
    },
  );
});

describe('Product specification', () => {
  const TYPES = {
    vision: (page) => page === 'docs/product/foundations/vision.md',
    'stakeholders and context of use': (page) =>
      page === 'docs/product/foundations/stakeholders.md',
    glossary: (page) => page === 'docs/product/foundations/glossary.md',
    'story specification': (page) => page.startsWith('docs/product/story/'),
    'experience specification': (page) =>
      page.startsWith('docs/product/experience/'),
    'storyteller specification': (page) =>
      page.startsWith('docs/product/storyteller/'),
    'product policy': (page) => page.startsWith('docs/product/policies/'),
    'acceptance scenario': (page) => page.startsWith('docs/product/scenarios/'),
  };
  const typeOf = (page) =>
    /^\*\*Type:\*\* ([^.]+)\./.exec(openingLine(page))?.[1].toLowerCase();
  const product = typed('docs/product/');

  test('DOC-11 every product page names a product type and lives in that type location', () => {
    assert.deepEqual(
      failures(product, (page) => TYPES[typeOf(page)]?.(page)),
      [],
    );
  });

  test('DOC-12 the vision, the stakeholders page and the glossary each exist exactly once', () => {
    const ofType = (type) => product.filter((page) => typeOf(page) === type);
    assert.deepEqual(ofType('vision'), ['docs/product/foundations/vision.md']);
    assert.deepEqual(ofType('glossary'), [
      'docs/product/foundations/glossary.md',
    ]);
    assert.deepEqual(ofType('stakeholders and context of use'), [
      'docs/product/foundations/stakeholders.md',
    ]);
  });

  test('DOC-13 requirement-bearing product pages use only the requirement-set headings, in order', () => {
    const bearing = [
      'story specification',
      'experience specification',
      'storyteller specification',
      'product policy',
    ];
    assert.deepEqual(
      failures(
        product.filter((page) => bearing.includes(typeOf(page))),
        usesRequirementSetHeadings,
      ),
      [],
    );
  });

  test('DOC-14 every scenario has Setup, Steps and Expected outcome, and each expected outcome links a product requirement', () => {
    const scenarios = product.filter(
      (page) => typeOf(page) === 'acceptance scenario',
    );
    assert.deepEqual(
      failures(
        scenarios,
        (page) => headings(page).join('|') === 'Setup|Steps|Expected outcome',
      ),
      [],
    );
    const unlinked = scenarios.flatMap((page) =>
      section(page, 'Expected outcome')
        .filter((node) => node.type === 'list')
        .flatMap((list) => list.children)
        .filter(
          (item) =>
            !linkedPages(page, [item]).some(
              (target) =>
                target.startsWith('docs/product/') &&
                !target.startsWith('docs/product/scenarios/'),
            ),
        )
        .map((item) => `${page}: ${plainText(item).slice(0, 60)}`),
    );
    assert.deepEqual(unlinked, []);
  });
});

describe('System requirements', () => {
  const CONCERNS = [
    'identity-and-access',
    'security-boundaries',
    'privacy-and-data-lifecycle',
    'data-integrity',
    'durability-and-recovery',
    'financial-integrity',
    'performance-and-capacity',
    'observability-and-operability',
    'compatibility-and-delivery',
    'engineering-environment',
  ].map((concern) => `docs/system/${concern}.md`);

  test('DOC-21 docs/system holds exactly the ten concern pages, each typed as system requirements', () => {
    assert.deepEqual(typed('docs/system/').sort(), [...CONCERNS].sort());
    assert.deepEqual(
      failures(CONCERNS, (page) =>
        openingLine(page).startsWith('**Type:** system requirements.'),
      ),
      [],
    );
  });

  test('DOC-22 every concern page uses only the requirement-set headings, in order', () => {
    assert.deepEqual(failures(CONCERNS, usesRequirementSetHeadings), []);
  });
});

describe('Architecture description', () => {
  const VIEWS = [
    'README',
    'context',
    'solution-strategy',
    'building-blocks',
    'information',
    'deployment',
    'threat-model',
    'risks-and-debt',
  ].map((view) => `docs/architecture/${view}.md`);
  const flowsAndConcepts = pages('docs/architecture/').filter((page) =>
    /^docs\/architecture\/(runtime|concepts)\/[a-z0-9-]+\.md$/.test(page),
  );

  test('DOC-25 docs/architecture holds exactly the views', () => {
    const extra = pages('docs/architecture/').filter(
      (page) => !VIEWS.includes(page) && !flowsAndConcepts.includes(page),
    );
    assert.deepEqual(extra, []);
    assert.deepEqual(
      failures(VIEWS, (view) => pages('docs/architecture/').includes(view)),
      [],
    );
  });

  test('DOC-29 every diagram is a Mermaid code block', () => {
    const blocks = pages('docs/architecture/').flatMap((page) =>
      codeBlocks(page)
        .filter((block) => block.lang !== 'mermaid')
        .map(() => page),
    );
    assert.deepEqual(blocks, []);
  });

  test('DOC-33 every concept and runtime flow links a system requirement page', () => {
    assert.deepEqual(
      failures(flowsAndConcepts, (page) =>
        linkedPages(page).some(
          (target) => target.startsWith('docs/system/') && !isRouter(target),
        ),
      ),
      [],
    );
  });

  test('DOC-34 every system concern is linked from a view other than the README', () => {
    const linked = new Set(
      typed('docs/architecture/').flatMap((page) => linkedPages(page)),
    );
    assert.deepEqual(
      failures(typed('docs/system/'), (concern) => linked.has(concern)),
      [],
    );
  });
});

describe('Decision records', () => {
  const records = typed('docs/decisions/');
  const number = (page) => path.basename(page).slice(0, 4);
  const STATUS =
    /^- \*\*Status:\*\* (Accepted|Superseded by \[(\d{4})\]\((\d{4}-[a-z0-9-]+\.md)\)|Deprecated: .+)$/m;
  const statusOf = (page) => STATUS.exec(read(page).source);

  test('DOC-36 every record is NNNN-<slug>.md with a unique number', () => {
    assert.deepEqual(
      failures(records, (page) =>
        /^\d{4}-[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(path.basename(page)),
      ),
      [],
    );
    assert.equal(new Set(records.map(number)).size, records.length);
  });

  test(
    'DOC-37 every record has the title, the metadata lines and the seven headings, in order',
    { todo: 'DOC-37 (not built)' },
    () => {
      const shaped = (page) => {
        const { source } = read(page);
        const metadata = source
          .split('\n')
          .filter((line) =>
            /^- \*\*(Status|Date|Scope|Decided by):\*\*/.test(line),
          )
          .map((line) => /\*\*([^:]+):/.exec(line)[1]);
        return (
          source.startsWith(`# ${number(page)} | `) &&
          metadata.join('|') === 'Status|Date|Scope|Decided by' &&
          headings(page).join('|') ===
            'Context|Decision drivers|Considered options|Decision|Consequences|Revisit when|Realized in'
        );
      };
      assert.deepEqual(failures(records, shaped), []);
    },
  );

  test(
    'DOC-38 every status is Accepted, Superseded by an existing record, or Deprecated',
    { todo: 'DOC-38 (not built)' },
    () => {
      const valid = (page) => {
        const status = statusOf(page);
        return (
          Boolean(status) &&
          (!status[3] || records.includes(`docs/decisions/${status[3]}`))
        );
      };
      assert.deepEqual(failures(records, valid), []);
    },
  );

  test(
    'DOC-41 Realized in links a requirement or architecture page',
    { todo: 'DOC-41 (not built)' },
    () => {
      const realized = (page) =>
        statusOf(page)?.[1].startsWith('Deprecated') ||
        linkedPages(page, section(page, 'Realized in')).some(
          (target) =>
            /^docs\/(product|system|architecture)\//.test(target) ||
            /\/(REQUIREMENTS|CONTRACT)\.md$/.test(target),
        );
      assert.deepEqual(failures(records, realized), []);
    },
  );

  test(
    'DOC-46 the router lists every record with the status of its status line',
    { todo: 'DOC-46 (not built)' },
    () => {
      const router = read('docs/decisions/README.md').source;
      const listed = (page) => {
        const row = router
          .split('\n')
          .find((line) => line.includes(`](${path.basename(page)})`));
        const status = statusOf(page)?.[0].replace('- **Status:** ', '');
        return (
          Boolean(row && status) &&
          row
            .split('|')
            .map((cell) => cell.trim())
            .includes(status)
        );
      };
      assert.deepEqual(failures(records, listed), []);
    },
  );
});

describe('Runbooks and guides', () => {
  const runbooks = typed('docs/runbooks/');
  const guides = typed('docs/guides/');

  test('DOC-47 every runbook is <environment>/<trigger>.md and its Environment links that deployment-view heading', () => {
    const placed = (page) => {
      const [, environment] =
        /^docs\/runbooks\/([a-z0-9-]+)\/[a-z0-9-]+\.md$/.exec(page) ?? [];
      const [, link] =
        /\*\*Environment:\*\* \[[^\]]+\]\(([^)]+)\)/.exec(openingLine(page)) ??
        [];
      return Boolean(
        environment &&
        link?.endsWith(`architecture/deployment.md#${environment}`),
      );
    };
    assert.deepEqual(failures(runbooks, placed), []);
  });

  test('DOC-50 every runbook has the eight sections in order and no others', () => {
    const expected =
      'Trigger|Authority|Impact|Preconditions|Steps|Verification|Back out|Escalation';
    assert.deepEqual(
      failures(runbooks, (page) => headings(page).join('|') === expected),
      [],
    );
  });

  test('DOC-51 every runbook ends with its Exercised line', () => {
    assert.deepEqual(
      failures(runbooks, (page) =>
        /^\*\*Exercised:\*\* (Not exercised|\[[^\]]+\]\([^)]+\))$/.test(
          lastLine(page),
        ),
      ),
      [],
    );
  });

  test('DOC-56 every guide is a page directly under docs/guides', () => {
    assert.deepEqual(
      failures(guides, (page) => /^docs\/guides\/[a-z0-9-]+\.md$/.test(page)),
      [],
    );
  });

  test('DOC-57 every guide has Prerequisites, Steps, Result and optionally Troubleshooting', () => {
    const shaped = (page) =>
      [
        'Prerequisites|Steps|Result',
        'Prerequisites|Steps|Result|Troubleshooting',
      ].includes(headings(page).join('|'));
    assert.deepEqual(failures(guides, shaped), []);
  });

  test('DOC-59 the first guide the router links is the fresh-clone guide', () => {
    const first = linkedPages('docs/guides/README.md').find((page) =>
      guides.includes(page),
    );
    assert.match(
      openingLine(first),
      /\*\*Task:\*\* Take a fresh clone to a running local system/,
    );
  });

  test('DOC-61 every pnpm script a procedure runs exists in the root package.json', () => {
    const { scripts } = JSON.parse(
      readFileSync(path.join(ROOT, 'package.json'), 'utf8'),
    );
    const BUILTIN = new Set([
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
    const missing = [...runbooks, ...guides].flatMap((page) =>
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
            !name.startsWith('-') && !BUILTIN.has(name) && !(name in scripts),
        )
        .map((name) => `${page}: pnpm ${name}`),
    );
    assert.deepEqual(missing, []);
  });
});
