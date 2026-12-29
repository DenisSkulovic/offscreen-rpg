// Whether a requirement set has the one format (.agents/rules/requirement-sets.md, trace rule 10).
import { readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

import { statementFindings, withoutTargets } from './check-trace-form.ts';
import { promisesFindings } from './check-trace-promises.ts';
import { sectionRows, type Finding } from './check-trace-sections.ts';

const KINDS = [
  'server package',
  'web package',
  'app',
  'tool',
  'infrastructure unit',
  'document tree',
];
const OPENING = ['ID prefix', 'Kind', 'Owns', 'Does not own'];
const SECTIONS = [
  'Purpose',
  'Promises',
  'Interface',
  'Required behavior',
  'Services',
  'Folders',
  'Owned data',
  'Invariants',
  'Bounds',
  'Best effort',
  'Concerns',
  'Not required',
  'Open questions',
];
const INTERFACE = {
  Offers: ['Name', 'Kind', 'Statements'],
  Errors: ['Error', 'Means', 'What changed', 'Statements'],
  Configuration: ['Setting', 'Required', 'Checked by', 'Statements'],
};
const CONCERNS = [
  'Authorization',
  'Untrusted input',
  'Secrets and personal data',
  'Concurrent calls',
  'Repetition and retry',
  'A dependency fails',
  'Atomicity',
  'Retention and erasure',
  'Telemetry',
  'Paid or external calls',
];
const REASON = /^None: \S.*\.$/;
const MAX_CELL = 200;

type Part = Readonly<{ name: string; body: string }>;

/** The parts of a text under its headings of one level; `##` or `###`. */
function partsOf(text: string, level: string): Part[] {
  const [, ...parts] = `\n${text}`.split(new RegExp(`\\n${level} `));
  return parts.map((part) => {
    const [name = '', ...body] = part.split('\n');
    return { name: name.trim(), body: body.join('\n').trim() };
  });
}

/** What is wrong with a part that must hold entries, or one line with the reason it has none. */
function fillingFindings({ name, body }: Part): string[] {
  if (body === '') {
    return [`${name} is empty; write \`None: <reason>.\``];
  }
  if (REASON.test(body)) {
    return [];
  }
  if (body.split('\n').some((line) => line.startsWith('None: '))) {
    return [`${name} is filled and also says \`None:\``];
  }
  return /^None\b/.test(body)
    ? [`${name} holds neither entries nor \`None: <reason>.\``]
    : [];
}

function openingFindings(unit: string, text: string): string[] {
  const opening = text.split('\n## ')[0] ?? '';
  const entries = [...opening.matchAll(/^- \*\*([^*]+):\*\* (.+)$/gm)];
  const kind = entries.find(([, name]) => name === 'Kind')?.[2] ?? '';
  const isKind = KINDS.includes(kind);
  return [
    ...(text.startsWith(`# ${unit} requirements\n`)
      ? []
      : [`the title is not \`# ${unit} requirements\``]),
    ...(entries.map(([, name]) => name).join() === OPENING.join()
      ? []
      : [`the opening is not the list ${OPENING.join(', ')}`]),
    ...(kind === '' || isKind ? [] : [`"${kind}" is no kind of unit`]),
  ];
}

function sectionFindings(sections: readonly Part[]): string[] {
  const names = sections.map(({ name }) => name);
  const missing = SECTIONS.filter((name) => !names.includes(name));
  const foreign = names.filter((name) => !SECTIONS.includes(name));
  const known = names.filter((name) => SECTIONS.includes(name));
  const inOrder = SECTIONS.filter((name) => names.includes(name));
  return [
    ...missing.map((name) => `the section ${name} is missing`),
    ...foreign.map((name) => `the section ${name} is not part of the format`),
    ...(known.join() === inOrder.join()
      ? []
      : ['the sections are not in their order']),
    ...sections
      .filter(({ name }) => name !== 'Interface')
      .flatMap(fillingFindings),
  ];
}

/** Whether the text holds a table with exactly these columns. */
const hasTable = (body: string, columns: readonly string[]): boolean =>
  body
    .split('\n')
    .some(
      (line) => line.replace(/\s*\|\s*/g, '|') === `|${columns.join('|')}|`,
    );

const prefixOf = (text: string): string | undefined =>
  /^- \*\*ID prefix:\*\* `([A-Z]{2,5})`$/m.exec(text)?.[1];

function interfaceFindings(body: string): string[] {
  const parts = partsOf(body, '###');
  const expected = Object.keys(INTERFACE);
  if (parts.map(({ name }) => name).join() !== expected.join()) {
    return [`Interface does not have the parts ${expected.join(', ')}`];
  }
  return Object.entries(INTERFACE).flatMap(([name, columns], index) => {
    const part = { name: `Interface, ${name}`, body: parts[index]?.body ?? '' };
    const filling = fillingFindings(part);
    return filling.length > 0 ||
      REASON.test(part.body) ||
      hasTable(part.body, columns)
      ? filling
      : [`${part.name} has no table with the columns ${columns.join(', ')}`];
  });
}

/** The set's own ID, or a linked one of another set. */
function citesStatement(answer: string, prefix: string | undefined): boolean {
  return [...answer.matchAll(/(\[?)\b([A-Z]{2,5})-\d+\b/g)].some(
    ([, link, cited]) => link !== '' || cited === prefix,
  );
}

function concernFindings(file: string, text: string): string[] {
  const prefix = prefixOf(text);
  const rows = (sectionRows(file, 'Concerns') ?? []).map(({ cells }) => cells);
  if (rows.map(([name]) => name).join() !== CONCERNS.join()) {
    return ['Concerns does not have its rows in their order'];
  }
  return rows
    .filter(
      ([, answer = '']) =>
        !citesStatement(answer, prefix) &&
        !REASON.test(answer) &&
        !answer.includes('](#open-questions)'),
    )
    .map(
      ([name = '']) =>
        `the concern ${name} names no statement and no \`None: <reason>.\``,
    );
}

/** The IDs with this set's prefix that a section cites and no statement has. */
function citationFindings(text: string, sections: readonly Part[]): string[] {
  const prefix = prefixOf(text);
  if (prefix === undefined) {
    return [];
  }
  return sections
    .filter(({ name }) =>
      ['Interface', 'Owned data', 'Concerns'].includes(name),
    )
    .flatMap(({ name, body }) => {
      const ids = body.match(new RegExp(`\\b${prefix}-\\d+\\b`, 'g')) ?? [];
      return [...new Set(ids)]
        .filter((id) => !text.includes(`- **${id}**`))
        .map((id) => `${name} cites ${id}, which the set does not declare`);
    });
}

const cellFindings = (sections: readonly Part[]): string[] =>
  sections
    .filter(({ body }) =>
      body
        .split('\n')
        .filter((line) => line.trim().startsWith('|'))
        .flatMap((line) => withoutTargets(line).split(/(?<!\\)\|/))
        .some((cell) => cell.trim().length > MAX_CELL),
    )
    .map(
      ({ name }) =>
        `${name} has a table cell of more than ${String(MAX_CELL)} characters`,
    );

function ownedDataFindings(
  sections: readonly Part[],
  tables: readonly string[],
): string[] {
  const data = sections.find(({ name }) => name === 'Owned data');
  return tables.length > 0 && data !== undefined && REASON.test(data.body)
    ? [
        `Owned data says \`None:\`, and the source declares ${tables.join(', ')}`,
      ]
    : [];
}

type Repository = Readonly<{
  root: string;
  files: readonly string[];
  setFiles: readonly string[];
}>;

/** Every departure of every set from the format, named with the unit so each is one finding. */
export function formatFindings({
  root,
  files,
  setFiles,
}: Repository): Finding[] {
  return setFiles.flatMap((file) => {
    const unit = relative(root, dirname(file)) || '.';
    const text = readFileSync(file, 'utf8');
    const sections = partsOf(text, '##');
    const tables = files
      .map((path) => relative(root, path))
      .filter((path) => path.startsWith(`${unit}/src/`))
      .filter((path) => path.endsWith('.table.ts'));
    const bodyOf = (name: string): string | undefined =>
      sections.find((section) => section.name === name)?.body;
    const interfaceBody = bodyOf('Interface');
    const promises = bodyOf('Promises');
    const openQuestions = bodyOf('Open questions') ?? '';
    const hasConcerns = sections.some(({ name }) => name === 'Concerns');
    return [
      ...openingFindings(unit, text),
      ...sectionFindings(sections),
      ...(interfaceBody === undefined ? [] : interfaceFindings(interfaceBody)),
      ...(promises === undefined
        ? []
        : promisesFindings({
            prefix: prefixOf(text),
            text,
            promises,
            openQuestions,
          })),
      ...(hasConcerns ? concernFindings(file, text) : []),
      ...citationFindings(text, sections),
      ...ownedDataFindings(sections, tables),
      ...cellFindings(sections),
      ...statementFindings(text),
    ].map((departure) => ({ unit, text: `${unit}: ${departure}` }));
  });
}
