/**
 * What a call may send: a path inside `/api/`, a server origin and header values. Input that fails
 * these checks is a programming error, never a transport failure, so it throws a `TypeError`.
 */

/** Caller input that cannot be sent. Nothing was sent, so it is never a transient failure. */
export function invalidInput(): TypeError {
  return new TypeError('Invalid API request');
}

export function headerValue(value: string): string {
  if (typeof value !== 'string' || value.length === 0 || hasControl(value)) {
    throw invalidInput();
  }
  return value;
}

function hasControl(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * The path Fetch will request, unchanged, once it is inside `/api/` in both readings: decoding
 * first alone would turn `%2F` into a segment that Fetch does not see, letting a later `..` climb out.
 */
export function requireApiPath(path: string): string {
  if (
    !isLiteralApiPath(path) ||
    !isDecodedApiPath(path.split('?', 1)[0] ?? '')
  ) {
    throw invalidInput();
  }
  return path;
}

/** The path as Fetch reads it: one leading slash, no fragment, plain, resolving under `/api/`. */
function isLiteralApiPath(path: string): boolean {
  return (
    typeof path === 'string' &&
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.includes('#') &&
    isPlain(path) &&
    new URL(path, 'http://api.invalid').pathname.startsWith('/api/')
  );
}

/** The path after percent-decoding: decodable, still plain, and its segments stay under `/api/`. */
function isDecodedApiPath(pathname: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  return isPlain(decoded) && underApi(decoded);
}

/** No backslash and no control character. */
function isPlain(text: string): boolean {
  return !text.includes('\\') && !hasControl(text);
}

function underApi(pathname: string): boolean {
  const stack: string[] = [];
  for (const segment of pathname.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (stack.length === 0) {
        return false;
      }
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  return stack[0] === 'api' && stack.length >= 2;
}

export function resolveRequestUrl(origin: string, path: string): string {
  let base: URL;
  try {
    base = new URL(origin);
  } catch {
    throw invalidInput();
  }
  if (
    base.username !== '' ||
    base.password !== '' ||
    (base.protocol !== 'http:' && base.protocol !== 'https:') ||
    base.pathname !== '/' ||
    base.search !== '' ||
    base.hash !== ''
  ) {
    throw invalidInput();
  }
  const url = new URL(path, base);
  if (url.origin !== base.origin) {
    throw invalidInput();
  }
  return url.href;
}
