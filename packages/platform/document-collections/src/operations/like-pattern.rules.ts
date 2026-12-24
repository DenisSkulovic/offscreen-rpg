/** `LIKE` pattern matching `needle` as a case-sensitive substring (escape char `\`). */
export function likeContains(needle: string): string {
  return `%${needle.replace(/[\\%_]/g, '\\$&')}%`;
}
