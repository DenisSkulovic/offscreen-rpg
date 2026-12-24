// `node:fs` in memory, for the unit tests of the configuration: what setup writes and the launcher
// reads, without a real file. What only the operating system decides (links, modes, exclusive
// creation) is in the integration tests.
import type * as FileSystem from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fs, vol } from 'memfs';
import { vi } from 'vitest';

/** Files of this folder that the configuration reads whatever the checkout is. */
const SHIPPED = ['scripted-route.json', 'admin-allowance-grants.sql'];

/** The module for `vi.mock('node:fs', …)`: empty, but for the shipped files. */
export async function memoryFiles(): Promise<Record<string, unknown>> {
  const real = await vi.importActual<typeof FileSystem>('node:fs');
  for (const name of SHIPPED) {
    const path = fileURLToPath(new URL(`../${name}`, import.meta.url));
    vol.fromJSON({ [path]: real.readFileSync(path, 'utf8') });
  }
  vol.mkdirSync(tmpdir(), { recursive: true });
  // memfs refuses to create a file that its own mode makes read-only; an operating system does not.
  const openSync = (path: string, flags: number, mode = 0o600) =>
    fs.openSync(path, flags, mode | 0o200);
  const files = { ...fs, openSync };
  return { ...files, default: files };
}
