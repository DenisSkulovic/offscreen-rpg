// The optional object storage: setup and validation.
import { join } from 'node:path';
import { chmodSync, mkdirSync } from 'node:fs';
import { port, secret } from './values.ts';
import { otherOptionalPorts } from './optional-ports.ts';
import { ROLE_FILES } from './role-files.ts';
import type { RoleValues } from './role-files.ts';
import { RUNTIME_DIR } from '../host-identity.ts';
import {
  exists,
  privateDir,
  serialize,
  writeExclusive,
} from './private-files.ts';
import { assertOwnProject, isBasePort } from './checkout.ts';
import type { Compose } from './checkout.ts';

export const OBJECTS_FILE = '.env.objects';

export const OBJECTS_KEYS = [
  'OBJECT_STORAGE_ACCESS_KEY_ID',
  'OBJECT_STORAGE_SECRET_ACCESS_KEY',
] as const;

export const OBJECTS_BUCKET = 'offscreen-dev';

/** Local S3 (SeaweedFS): one port, one generated identity in a private directory. */
export function setupObjects(
  root: string,
  compose: Compose,
  requested: string | undefined,
): string {
  const objectsPort = port(requested, 'object storage port');
  const project = compose.values.COMPOSE_PROJECT_NAME;
  if (
    isBasePort(compose, objectsPort) ||
    otherOptionalPorts(root, project, ROLE_FILES.objectsPorts).includes(
      objectsPort,
    )
  ) {
    throw new Error('object storage port must differ from other ports');
  }
  const runtimeDir = join(root, RUNTIME_DIR);
  const dir = join(runtimeDir, 'objects');
  const portsFile = join(root, ROLE_FILES.objectsPorts);
  const secretsFile = join(root, OBJECTS_FILE);
  for (const target of [portsFile, secretsFile, dir]) {
    if (exists(target)) {
      throw new Error(
        `${target} already exists; setup never overwrites or adopts objects state`,
      );
    }
  }
  if (!exists(runtimeDir)) {
    mkdirSync(runtimeDir, { mode: 0o700 });
  }
  privateDir(runtimeDir, RUNTIME_DIR);
  const accessKey = secret();
  const secretKey = secret();
  mkdirSync(dir, { mode: 0o700 });
  chmodSync(dir, 0o700);
  writeExclusive(
    join(dir, 's3.json'),
    `${JSON.stringify({
      identities: [
        {
          name: 'development',
          credentials: [{ accessKey, secretKey }],
          actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
        },
      ],
    })}\n`,
    0o444,
  );
  writeExclusive(
    secretsFile,
    serialize({
      OBJECT_STORAGE_ACCESS_KEY_ID: accessKey,
      OBJECT_STORAGE_SECRET_ACCESS_KEY: secretKey,
    }),
    0o600,
  );
  writeExclusive(
    portsFile,
    serialize({
      COMPOSE_PROJECT_NAME: project,
      OBJECT_STORAGE_PORT: objectsPort,
    }),
    0o600,
  );
  return project;
}

/** The `COMPOSE_PROJECT_NAME` an object storage ports file must carry. */
export function validateObjectsRole(
  values: RoleValues<'objectsPorts'>,
  compose: Compose,
): void {
  assertOwnProject(ROLE_FILES.objectsPorts, values, compose);
}
