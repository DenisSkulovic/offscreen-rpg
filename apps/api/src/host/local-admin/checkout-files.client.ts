import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAdminLoginServices } from '@offscreen/admin';

type ReadProfile = ReturnType<
  typeof createAdminLoginServices
>['localSetup']['readProfile'];

/** The checkout's files the local Admin startup reads. */
export class CheckoutFilesClient {
  private readonly localSetup = createAdminLoginServices().localSetup;

  constructor(
    /** Replaced only by tests; the default goes from `dist/src/host/local-admin` up. */
    readonly checkout = fileURLToPath(
      new URL('../../../../../../', import.meta.url),
    ),
  ) {}

  realPath(path: string): string {
    return realpathSync(path);
  }

  readProfile(...args: Parameters<ReadProfile>): ReturnType<ReadProfile> {
    return this.localSetup.readProfile(...args);
  }

  readGrants(path: string): string {
    return readFileSync(path, 'utf8');
  }
}
