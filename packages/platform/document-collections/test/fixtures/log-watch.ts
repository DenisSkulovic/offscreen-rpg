import { vi } from 'vitest';

/** Everything that is written to the console or the standard output from now on. */
export function watchLog(): readonly unknown[] {
  const logged: unknown[] = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...values: unknown[]) => {
      logged.push(values);
    });
  }
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    logged.push(chunk);
    return true;
  });
  return logged;
}
