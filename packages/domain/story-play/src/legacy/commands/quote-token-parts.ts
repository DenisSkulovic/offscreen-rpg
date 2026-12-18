/** The body, key id and MAC of a quote token; undefined unless there are exactly three. */
export function quoteTokenParts(
  token: string,
): readonly [string, string, string] | undefined {
  const [body, keyId, mac, ...extra] = token.split('.');
  return body !== undefined &&
    keyId !== undefined &&
    mac !== undefined &&
    extra.length === 0
    ? [body, keyId, mac]
    : undefined;
}
