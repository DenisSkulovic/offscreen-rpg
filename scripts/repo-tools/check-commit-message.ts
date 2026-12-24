#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import process from 'node:process';

const ALLOWED_TYPES = new Set([
  'feat',
  'fix',
  'refactor',
  'perf',
  'test',
  'docs',
  'policy',
  'build',
  'ci',
  'infra',
  'lab',
  'chore',
  'revert',
]);
const AUTO_GIT_MESSAGES =
  /^(?:Merge\b|Revert "|(?:fixup|squash|amend|reword)! )/;
const HEADER = /^([a-z]+)\(([A-Za-z0-9][A-Za-z0-9._/-]*)\): (.+)$/;

const CATCH_ALL_OUTCOME =
  /^(?:update|changes|misc|stuff|wip|work|fixes|improvements)(?:\b|$)/i;
const EMPTY_VALUE = /^(?:n\/?a|none|tbd|todo|unknown)$/i;

/** Errors in the parts of a well-formed `type(scope): outcome` header. */
function headerErrors(type: string, scope: string, outcome: string): string[] {
  const errors: string[] = [];
  if (!ALLOWED_TYPES.has(type)) {
    errors.push(
      'Unknown type "' +
        type +
        '". Allowed: ' +
        [...ALLOWED_TYPES].join(', ') +
        '.',
    );
  }
  if (/[/.]{2}|\/\//.test(scope) || /[./-]$/.test(scope)) {
    errors.push(
      'Scope must name a meaningful subsystem or Change code, without empty path segments.',
    );
  }
  if (outcome.trim().length < 12) {
    errors.push(
      'Subject outcome is too vague; describe the actual result in at least 12 characters.',
    );
  }
  if (/[.]$/.test(outcome)) {
    errors.push('Do not end the subject with a period.');
  }
  if (CATCH_ALL_OUTCOME.test(outcome.trim())) {
    errors.push(
      'Do not start the outcome with a catch-all word; state what changed.',
    );
  }
  return errors;
}

function subjectErrors(subject: string): string[] {
  const match = HEADER.exec(subject);
  if (!match) {
    return [
      'Subject must be type(scope): achieved outcome (for example fix(STORY03/control): publish saved results through GA).',
    ];
  }
  const [, type = '', scope = '', outcome = ''] = match;
  return headerErrors(type, scope, outcome);
}

const isMissing = (value: string): boolean =>
  value.length < 10 || EMPTY_VALUE.test(value);

function bodyErrors(body: readonly string[]): string[] {
  const errors: string[] = [];
  const field = (name: string): string =>
    body
      .find((line) => line.startsWith(name))
      ?.slice(name.length)
      .trim() ?? '';
  if (isMissing(field('Why:'))) {
    errors.push('Add Why: with a concrete reason (at least 10 characters).');
  }
  const evidence = field('Evidence:');
  if (isMissing(evidence)) {
    errors.push(
      'Add Evidence: with an actual check/result or NOT RUN (reason).',
    );
  } else if (/^NOT RUN\s*$/i.test(evidence)) {
    errors.push(
      'Evidence: NOT RUN requires a reason, e.g. NOT RUN (needs Temporal).',
    );
  }
  return errors;
}

/** Validate NEW human-authored commits. Historical commits are never rewritten. */
function validateCommitMessage(raw: string): string[] {
  const text = raw.replace(/\r\n?/g, '\n');
  const lines = text.split('\n').filter((line) => !line.startsWith('#'));
  while (lines.at(-1) === '') {
    lines.pop();
  }
  const subject = lines[0] ?? '';

  if (AUTO_GIT_MESSAGES.test(subject)) {
    return [];
  }
  const errors = subjectErrors(subject);
  if (subject.length > 100) {
    errors.push(
      `Subject is ${String(subject.length)} characters; maximum is 100.`,
    );
  }
  if (lines[1] !== '') {
    errors.push('Put exactly one blank line between subject and body.');
  }
  return [...errors, ...bodyErrors(lines.slice(2))];
}

const EXAMPLE =
  '\nExample:\nfix(STORY03/control): publish saved results through Game Authority\n\nWhy: Control-worker SQL writes bypassed the selected publication owner.\nEvidence: targeted custody tests PASS; connected browser run NOT RUN.\nRemaining: cold kind browser proof in TURN03.\n';

function checkFile(path: string): void {
  try {
    const errors = validateCommitMessage(readFileSync(path, 'utf8'));
    if (errors.length > 0) {
      console.error(
        '\nCommit message rejected:\n' +
          errors.map((error) => '  - ' + error).join('\n'),
      );
      console.error(EXAMPLE);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(
      `Commit message check failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 2;
  }
}

const path = process.argv[2];
if (path === undefined || path === '' || path === '--help') {
  console.error(
    'Usage: node scripts/repo-tools/check-commit-message.ts <commit-message-file>',
  );
  process.exitCode = path === '--help' ? 0 : 2;
} else {
  checkFile(path);
}
