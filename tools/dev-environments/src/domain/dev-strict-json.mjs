import { refusal } from './dev-worktree-registry.mjs';

const malformed = () => refusal('frame-malformed', 'strict JSON frame is malformed');

/** JSON parser that refuses duplicate object keys. Throws `frame-malformed`. */
export function parseStrictJson(text) {
  let i = 0;
  const fail = () => {
    throw malformed();
  };
  const ws = () => {
    while (i < text.length && ' \t\r\n'.includes(text[i])) i += 1;
  };
  const str = () => {
    const start = i;
    i += 1;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (i >= text.length) fail();
    i += 1;
    try {
      return JSON.parse(text.slice(start, i));
    } catch {
      return fail();
    }
  };
  const value = (depth) => {
    if (depth > 8) fail();
    ws();
    const c = text[i];
    if (c === '{') {
      i += 1;
      const out = {};
      const seen = new Set();
      ws();
      if (text[i] === '}') {
        i += 1;
        return out;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        const key = str();
        if (seen.has(key)) fail();
        seen.add(key);
        ws();
        if (text[i] !== ':') fail();
        i += 1;
        Object.defineProperty(out, key, {
          value: value(depth + 1),
          enumerable: true,
          writable: true,
          configurable: true,
        });
        ws();
        if (text[i] === ',') {
          i += 1;
          continue;
        }
        if (text[i] === '}') {
          i += 1;
          return out;
        }
        fail();
      }
    }
    if (c === '[') {
      i += 1;
      const out = [];
      ws();
      if (text[i] === ']') {
        i += 1;
        return out;
      }
      for (;;) {
        out.push(value(depth + 1));
        ws();
        if (text[i] === ',') {
          i += 1;
          continue;
        }
        if (text[i] === ']') {
          i += 1;
          return out;
        }
        fail();
      }
    }
    if (c === '"') return str();
    const m = /^(?:-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?|true|false|null)/.exec(
      text.slice(i, i + 40),
    );
    if (m === null) return fail();
    i += m[0].length;
    return JSON.parse(m[0]);
  };
  const result = value(0);
  ws();
  if (i !== text.length) fail();
  return result;
}