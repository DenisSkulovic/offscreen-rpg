// Says to which part a file of the harness belongs (.agents/REQUIREMENTS.md, "Core, stacks and project").
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CORE =
  /^(?:(?:AGENTS|CLAUDE|CHATGPT|WORKFLOW|docs\/REQUIREMENTS)\.md|\.agnix\.toml|docs\/test(?:\/.*)?|\.(?:agents|claude|cursor)(?:\/.*)?|\.github\/(?:copilot-instructions\.md|pull_request_template\.md|ISSUE_TEMPLATE(?:\/.*)?))$/;
const header = z.object({ metadata: z.object({ part: z.string() }) });

export type Part = 'core' | 'stack' | 'project' | 'outside';

/** The part that the header of a skill names: `core` when it names none. */
export function skillPart(name: string): string {
  const file = path.join(ROOT, '.agents/skills', name, 'SKILL.md');
  const [, yaml = ''] =
    /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(file, 'utf8')) ?? [];
  return header.safeParse(parse(yaml)).data?.metadata.part ?? 'core';
}

/** The part of a file or folder, named from the root of the repository. */
export function partOf(file: string): Part {
  if (/^\.agents\/project(?:\/|$)|^\.cursor\/rules\/project-/.test(file)) {
    return 'project';
  }
  if (/^\.agents\/stacks(?:\/|$)|^\.cursor\/rules\/stack-/.test(file)) {
    return 'stack';
  }
  const [, skill] =
    /^\.(?:agents|claude)\/skills\/([^/]+)(?:\/|$)/.exec(file) ?? [];
  if (
    skill !== undefined &&
    existsSync(path.join(ROOT, '.agents/skills', skill, 'SKILL.md'))
  ) {
    const part = skillPart(skill);
    return part === 'core' || part === 'project' ? part : 'stack';
  }
  return CORE.test(file) ? 'core' : 'outside';
}
