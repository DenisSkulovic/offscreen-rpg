import { builtinManifestSchema } from '@offscreen/storyteller';

const COMMANDS = ['check', 'publish', 'archive', 'restore'] as const;
export type Command = (typeof COMMANDS)[number];

function usage(): string {
  return [
    'Usage:',
    '  storyteller-publish check <content-dir>',
    '  storyteller-publish publish <content-dir> --operator <id> [--source-ref <sha>]',
    '  storyteller-publish archive <key> --operator <id>',
    '  storyteller-publish restore <key> --operator <id>',
  ].join('\n');
}

function parseFlags(command: Command, rest: string[]) {
  let operator: string | undefined;
  let sourceRef: string | null = null;
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === '--operator') {
      operator = rest[index + 1];
      index += 1;
    } else if (token === '--source-ref' && command === 'publish') {
      sourceRef = rest[index + 1] ?? '';
      index += 1;
    } else {
      throw new Error(`unknown argument: ${String(token)}`);
    }
  }
  return { operator, sourceRef };
}

function checkFlagValues(
  command: Command,
  target: string,
  { operator, sourceRef }: ReturnType<typeof parseFlags>,
): void {
  if (command !== 'check' && !operator) {
    throw new Error(`${command} requires --operator <id>`);
  }
  // `builtin:<operator>` is stored as the revision author, within 256 characters.
  if (operator !== undefined && operator.length > 248) {
    throw new Error('--operator must be at most 248 characters');
  }
  if (sourceRef !== null && (sourceRef.length < 1 || sourceRef.length > 256)) {
    throw new Error('--source-ref must be 1 to 256 characters');
  }
  checkKey(command, target);
}

function checkKey(command: Command, target: string): void {
  const takesKey = command === 'archive' || command === 'restore';
  if (takesKey && !builtinManifestSchema.shape.key.safeParse(target).success) {
    throw new Error(`invalid built-in key: ${JSON.stringify(target)}`);
  }
}

/** The command line, checked; an error's message is the command's own text. */
export function parseArgs(argv: string[]) {
  const [name, target, ...rest] = argv;
  const command = COMMANDS.find((candidate) => candidate === name);
  if (!command || !target) {
    throw new Error(usage());
  }
  const flags = parseFlags(command, rest);
  checkFlagValues(command, target, flags);
  const { operator, sourceRef } = flags;
  return { command, target, operator: operator ?? '', sourceRef };
}
