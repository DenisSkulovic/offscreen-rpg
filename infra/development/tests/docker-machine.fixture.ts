// A WSL machine with Docker Desktop, for the tests of what docker-identity.ts and docker-engine.ts accept.
import { createHash } from 'node:crypto';
import type { IdentityIo } from '../docker-identity.ts';

/** A file of the checkout that a container binds. */
export const P = '/home/u/proj/infra/development/postgres-init.sh';

export const DISTRO = 'Ubuntu-24.04';

export const sha = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

export const entryPath = (path: string, distro = DISTRO) =>
  `/mnt/wsl/docker-desktop-bind-mounts/${distro}/${sha(path)}`;

export const unc = (distro: string, path: string) =>
  `\\\\wsl.localhost\\${distro}${path.replaceAll('/', '\\')}`;

export const refused = (code: string) => ({ ok: false, code });

interface FakeNode {
  readonly kind: 'file' | 'dir' | 'link';
  readonly dev: bigint;
  readonly ino: bigint;
  /** What a link points to. */
  readonly target?: string;
}

export const file = (ino: bigint, dev = 2096n): FakeNode => ({
  kind: 'file',
  dev,
  ino,
});

const failure = (code: string) => Object.assign(new Error(code), { code });

/**
 * A machine on which `P` is bound under its opaque name. Every refusal below changes exactly one
 * property of it.
 */
export class FakeMachine implements IdentityIo {
  readonly nodes = new Map([
    [P, file(1919765n)],
    [entryPath(P), file(1919765n)],
  ]);
  readonly real = new Map<string, string>();
  readonly unreadable = new Set<string>();
  wslRoot = `\\\\wsl.localhost\\${DISTRO}\\`;
  wslFails = false;
  desktopMarker = true;

  lstatSync(path: string) {
    if (this.unreadable.has(path)) {
      throw failure('EIO');
    }
    const node = this.nodes.get(path);
    if (node === undefined) {
      throw failure('ENOENT');
    }
    return {
      dev: node.dev,
      ino: node.ino,
      isFile: () => node.kind === 'file',
      isSymbolicLink: () => node.kind === 'link',
    };
  }

  statSync(path: string) {
    return this.lstatSync(this.nodes.get(path)?.target ?? path);
  }

  realpathSync(path: string) {
    return this.real.get(path) ?? path;
  }

  existsSync(path: string) {
    return path === '/mnt/wsl/docker-desktop' && this.desktopMarker;
  }

  wslpath(path: string) {
    if (this.wslFails) {
      throw new Error('wslpath failed');
    }
    return path === '/' ? this.wslRoot : unc(DISTRO, path);
  }
}

/** The machine with one change. */
export function machine(change: (io: FakeMachine) => void = () => undefined) {
  const io = new FakeMachine();
  change(io);
  return io;
}
