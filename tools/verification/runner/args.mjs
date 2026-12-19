const KNOWN_SUBJECTS = new Set(['infra', 'package', 'app']);
const VALUE_FLAGS = new Set(['--profile', '--section']);
const SWITCH_FLAGS = new Set(['--plan', '--live', '--json']);

/** @typedef {{ ok: true, command: 'list' } | { ok: true, kind: 'infra' | 'package' | 'app', name?: string, profile?: string, section?: string, plan: boolean, live: boolean, json: boolean } | { ok: false, exitCode: number, message: string }} ParsedArgs */

const refuse = (message) => ({ ok: false, exitCode: 2, message });

function parseListArgs(argv) {
  for (const token of argv.slice(1)) {
    if (token === '--json') continue;
    return refuse(
      token.startsWith('--')
        ? `unknown option: ${token}`
        : 'unexpected positional arguments',
    );
  }
  if (argv.filter((token) => token === '--json').length > 1) {
    return refuse('duplicate option: --json');
  }
  return { ok: true, command: 'list', json: argv.includes('--json') };
}

/**
 * Read the flag at `index`. Returns a refusal, or the flag's name and value
 * (a switch is `true`) and the index of its last token.
 */
function readFlag(argv, index, seen) {
  const token = argv[index];
  if (!VALUE_FLAGS.has(token) && !SWITCH_FLAGS.has(token)) {
    return { refusal: refuse(`unknown option: ${token}`) };
  }
  if (seen.has(token)) {
    return { refusal: refuse(`duplicate option: ${token}`) };
  }
  seen.add(token);
  if (SWITCH_FLAGS.has(token)) {
    return { key: token.slice(2), value: true, last: index };
  }
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    return { refusal: refuse(`${token} requires a value`) };
  }
  return { key: token.slice(2), value, last: index + 1 };
}

function parseSubjectArgs(kind, argv) {
  /** @type {Record<string, boolean | string | undefined>} */
  const flags = { plan: false, live: false, json: false };
  const seen = new Set();
  let name;
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith('--')) {
      if (kind === 'infra' || name) {
        return refuse('unexpected positional arguments');
      }
      name = token;
      continue;
    }
    const flag = readFlag(argv, index, seen);
    if (flag.refusal) return flag.refusal;
    flags[flag.key] = flag.value;
    index = flag.last;
  }
  if (flags.plan && flags.live) {
    return refuse('--plan and --live are mutually exclusive');
  }
  return {
    ok: true,
    kind,
    name,
    profile: typeof flags.profile === 'string' ? flags.profile : undefined,
    section: typeof flags.section === 'string' ? flags.section : undefined,
    plan: Boolean(flags.plan),
    live: Boolean(flags.live),
    json: Boolean(flags.json),
  };
}

/**
 * @param {string[]} argv
 * @returns {ParsedArgs}
 */
export function parseCliArgs(argv) {
  if (argv.length === 0) return refuse('missing command');
  if (argv[0] === 'list') return parseListArgs(argv);
  if (!KNOWN_SUBJECTS.has(argv[0])) {
    return refuse(`unknown command: ${argv[0]}`);
  }
  return parseSubjectArgs(argv[0], argv);
}
