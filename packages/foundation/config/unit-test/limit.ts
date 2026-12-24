export type Measured = Readonly<{ file: string; name: string; ms: number }>;

/** The longest a unit test case, or everything a file does outside its cases, may take (CFG-12). */
export const LIMIT_MS = 500;

/** The report of the measured times over the limit, empty when there are none. */
export function overLimit(measured: readonly Measured[]): string {
  const over = measured.filter(({ ms }) => ms > LIMIT_MS);
  if (over.length === 0) {
    return '';
  }
  const lines = over.map(
    ({ file, name, ms }) =>
      `  ${file} > ${name}: ${String(Math.round(ms))} ms\n`,
  );
  return `\nUnit test cases over the ${String(LIMIT_MS)} ms limit. Make them do less, or move them to the integration tests:\n${lines.join('')}`;
}
