/** Titles are bounded in characters, matching the table CHECK (`char_length`). */
export function isTitleWithinBounds(title: string): boolean {
  const length = Array.from(title).length;
  return length >= 1 && length <= 200;
}
