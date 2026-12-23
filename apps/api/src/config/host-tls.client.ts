import { X509Certificate, createPrivateKey } from 'node:crypto';
import { constants, closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { NestApplicationOptions } from '@nestjs/common';

export type HostTlsOptions = NonNullable<
  NestApplicationOptions['httpsOptions']
>;

const MAX_PEM_BYTES = 16384;

export class HostTlsClient {
  /**
   * Development-host TLS pair. Both variables absent means plain HTTP (the direct production binding);
   * anything partial, relative, unreadable, mismatched or present in production fails with a message
   * that never contains a path or key material.
   */
  read(env: Record<string, string | undefined>): HostTlsOptions | undefined {
    const certPath = env.DEV_API_TLS_CERT_FILE;
    const keyPath = env.DEV_API_TLS_KEY_FILE;
    if (certPath === undefined && keyPath === undefined) {
      return undefined;
    }
    if (!certPath || !keyPath) {
      throw new Error('Invalid API host TLS configuration: incomplete pair');
    }
    if (env.NODE_ENV === 'production') {
      throw new Error('Invalid API host TLS configuration: not for production');
    }
    if (!isAbsolute(certPath) || !isAbsolute(keyPath)) {
      throw new Error(
        'Invalid API host TLS configuration: paths must be absolute',
      );
    }
    const cert = this.readPrivateFile(certPath, 'host certificate');
    const key = this.readPrivateFile(keyPath, 'host private key');
    try {
      const certificate = new X509Certificate(cert);
      if (!certificate.checkPrivateKey(createPrivateKey(key))) {
        throw new Error();
      }
    } catch {
      throw new Error(
        'Invalid API host TLS configuration: malformed or mismatched pair',
      );
    }
    return { cert, key };
  }

  /** Reads one owned, private, regular file through a no-follow descriptor. */
  private readPrivateFile(path: string, label: string): string {
    let fd: number;
    try {
      fd = openSync(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
    } catch {
      throw new Error(`${label} must be a readable regular file`);
    }
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile()) {
        throw new Error(`${label} must be a regular file`);
      }
      if (
        typeof process.getuid === 'function' &&
        stat.uid !== process.getuid()
      ) {
        throw new Error(`${label} must be owned by this user`);
      }
      const mode = stat.mode & 0o777;
      if (mode !== 0o600 && mode !== 0o400) {
        throw new Error(`${label} must have mode 0600 or 0400`);
      }
      if (stat.size > MAX_PEM_BYTES) {
        throw new Error(`${label} is too large`);
      }
      const buffer = Buffer.alloc(stat.size);
      let offset = 0;
      while (offset < buffer.length) {
        const count = readSync(
          fd,
          buffer,
          offset,
          buffer.length - offset,
          null,
        );
        if (count === 0) {
          break;
        }
        offset += count;
      }
      return buffer.subarray(0, offset).toString('utf8');
    } finally {
      closeSync(fd);
    }
  }
}
