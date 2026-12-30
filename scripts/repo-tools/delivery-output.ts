// How the delivery report writes its lines.
import process from 'node:process';

const percent = (part: number, whole: number): string =>
  whole === 0 ? '' : ` (${String(Math.round((100 * part) / whole))}%)`;
export const share = (part: number, whole: number): string =>
  `${String(part)} of ${String(whole)}${percent(part, whole)}`;
export const print = (name: string, value: string): void => {
  process.stdout.write(`${name.padEnd(36)}${value}\n`);
};
