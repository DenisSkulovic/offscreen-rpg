// Invoked by Cursor subagentStart. Allow Auto for bounded utility children and
// Composer 2.5 Standard for substantive children. Grok Low/Medium requires
// explicit user-controlled local opt-in in the hook
// process environment. This is a cost guard, not an authentication boundary:
// it does not control parent model selection or platform billing.
import process from 'node:process';

/** Why the model is refused, or null when it is allowed. */
export function verdictForModel(
  value: unknown,
  grokApproved = false,
): string | null {
  if (typeof value !== 'string') {
    return 'Missing Cursor subagent_model';
  }
  const model = value.trim().toLowerCase();
  if (model === 'auto') {
    return null;
  }
  const match = /^([a-z0-9.-]+)\[([^\]]*)\]$/.exec(model);
  if (!match) {
    return 'Model variant must explicitly include effort/speed; bare model and aliases are denied';
  }
  const [, base, raw] = match;
  const params = new Map<string, string>();
  if (!raw) {
    return 'Empty model parameters cannot verify standard speed';
  }
  for (const part of raw.split(',')) {
    const kv = /^([a-z_]+)\s*=\s*([a-z0-9.-]+)$/.exec(part.trim());
    const [, key = '', setting = ''] = kv ?? [];
    if (!kv || params.has(key)) {
      return 'Malformed or repeated model parameter';
    }
    params.set(key, setting);
  }
  if (
    base === 'composer-2.5' &&
    params.size === 1 &&
    params.get('fast') === 'false'
  ) {
    return null;
  }
  if (
    base === 'grok-4.6' &&
    params.size === 2 &&
    params.get('fast') === 'false' &&
    (params.get('effort') === 'low' || params.get('effort') === 'medium')
  ) {
    return grokApproved
      ? null
      : 'Grok requires an explicitly owner-approved task and AGENTS_CURSOR_ALLOW_GROK=owner-approved in the hook environment';
  }
  return 'Only Auto, Composer 2.5 Standard, or opt-in Grok 4.6 Low/Medium Standard are permitted';
}

type Verdict =
  { permission: 'allow' } | { permission: 'deny'; user_message: string };

export function evaluate(
  payload: unknown,
  options: { grokApproved?: boolean } = {},
): Verdict {
  if (
    payload === null ||
    typeof payload !== 'object' ||
    Array.isArray(payload)
  ) {
    return {
      permission: 'deny',
      user_message: 'Cost policy: missing/malformed subagent hook payload',
    };
  }
  const grokApproved =
    options.grokApproved ??
    process.env.AGENTS_CURSOR_ALLOW_GROK === 'owner-approved';
  const problem = verdictForModel(
    'subagent_model' in payload ? payload.subagent_model : undefined,
    grokApproved,
  );
  if (problem) {
    return {
      permission: 'deny',
      user_message:
        'Subagent blocked by the model policy: ' +
        problem +
        '. Use Auto only for bounded utility missions; otherwise default to Composer Standard. Never disable this guard as a model fallback.',
    };
  }
  return { permission: 'allow' };
}

const answer = (payload: unknown): void => {
  process.stdout.write(`${JSON.stringify(evaluate(payload))}\n`);
};

if (import.meta.main) {
  let body = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    body += String(chunk);
    if (body.length > 65536) {
      answer(null);
      process.exit(2);
    }
  });
  process.stdin.on('end', () => {
    try {
      answer(JSON.parse(body));
    } catch {
      answer(null);
      process.exitCode = 2;
    }
  });
  process.stdin.on('error', () => {
    answer(null);
    process.exitCode = 2;
  });
}
