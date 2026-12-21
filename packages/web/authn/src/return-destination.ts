/**
 * AW-5: the return destination, if it is a path on Web's own origin in every decoding: one leading `/`,
 * no second `/` or `\` after it, no dot segment and no control character. Anything else is dropped.
 */
export function returnDestination(
  value: string | null | undefined,
): string | undefined {
  if (!value) {
    return undefined;
  }
  let reading = value;
  // Each pass decodes once more; a value still changing after a few passes is refused.
  for (let pass = 0; pass < 4; pass += 1) {
    if (!isPlainPath(reading)) {
      return undefined;
    }
    let next: string;
    try {
      next = decodeURIComponent(reading);
    } catch {
      return undefined;
    }
    if (next === reading) {
      return value;
    }
    reading = next;
  }
  return undefined;
}

function isPlainPath(path: string): boolean {
  const pathname = path.split(/[?#]/, 1)[0] ?? '';
  return (
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.includes('\\') &&
    !/\p{Cc}/u.test(path) &&
    !pathname.split('/').some((segment) => segment === '.' || segment === '..')
  );
}
