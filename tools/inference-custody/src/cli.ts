import {
  constants,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
} from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

import { createUsageCustodyOperator } from '@offscreen/usage-custody';
import { z } from 'zod';

import {
  TargetParseError,
  createOperatorDatabaseFactory,
  parseProtectedTargetFile,
} from './target.js';

const MAX_REQUEST_BYTES = 16 * 1024;

const ALLOWED_COMMANDS = new Set([
  'inspect',
  'publish-scope',
  'bind-grant',
  'close-abandoned',
  'reconcile-claimed',
]);

const FORBIDDEN_COMMANDS = new Set(['enable', 'unstick', 'reopen']);

const uuidSchema = z.uuid();

const nativeRunBindingSchema = z
  .object({
    namespaceId: uuidSchema,
    namespaceName: z.string().min(1).max(256),
    workflowId: z.string().min(1).max(256),
    runNativeId: z.string().min(1).max(256),
    workflowType: z.string().min(1).max(256),
    taskQueue: z.string().min(1).max(256),
  })
  .strict();

const inspectRequestSchema = z
  .object({
    operationId: uuidSchema,
  })
  .strict();

const publishScopeRequestSchema = z
  .object({
    scope: z.enum(['platform', 'account', 'story']),
    scopeKey: z.union([z.literal('platform'), uuidSchema]),
    expectedRevision: z.number().int().nullable(),
    snapshot: z.unknown(),
  })
  .strict();

const bindGrantRequestSchema = z
  .object({
    operationId: uuidSchema,
    grantId: uuidSchema,
    ownerId: z.string().min(1).max(200),
    accountId: uuidSchema,
    runId: uuidSchema,
    purpose: z.string().min(1).max(100),
    recipeId: z.enum(['direct.v1', 'read-then-result.v1']),
    storyId: uuidSchema.nullable(),
    routeId: z.string().min(1).max(100),
  })
  .strict();

const closeAbandonedRequestSchema = z
  .object({
    operationId: uuidSchema,
    native: nativeRunBindingSchema,
    accountId: uuidSchema,
    runId: uuidSchema,
    expectedRevision: z.number().int().min(0),
    reason: z.enum(['terminal', 'deadline']),
  })
  .strict();

const reconcileClaimedRequestSchema = z
  .object({
    operationId: uuidSchema,
    attemptId: uuidSchema,
  })
  .strict();

type OperatorAuthority = Parameters<typeof createUsageCustodyOperator>[1];

type CustodyResult<T> =
  | Readonly<{ kind: 'ok'; value: T }>
  | Readonly<{ kind: 'refused'; code: string }>
  | Readonly<{ kind: 'unknown'; code: string }>;

type CliOutput =
  | Readonly<{ kind: 'ok'; value: unknown }>
  | Readonly<{ kind: 'refused'; code: string }>;

function writeOutput(output: CliOutput): void {
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

function refuse(code: string): never {
  writeOutput({ kind: 'refused', code });
  process.exit(1);
}

function succeed(value: unknown): never {
  writeOutput({ kind: 'ok', value: sanitizeOutput(value) });
  process.exit(0);
}

function sanitizeOutput(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeOutput(entry));
  }
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (
      key === 'password' ||
      key === 'connectionString' ||
      key === 'operatorConnectionUrl'
    ) {
      continue;
    }
    result[key] = sanitizeOutput(entry);
  }
  return Object.freeze(result);
}

function assertPrivateAbsolutePath(
  filePath: string,
  uid: number | undefined,
): void {
  if (
    typeof filePath !== 'string' ||
    !isAbsolute(filePath) ||
    filePath.includes('\0')
  ) {
    throw new TargetParseError('protected request path must be an absolute path');
  }

  const parent = dirname(filePath);
  const parentStat = lstatSync(parent);
  if (parentStat.isSymbolicLink() || !parentStat.isDirectory()) {
    throw new TargetParseError('protected request parent is not a directory');
  }
  if (uid !== undefined && parentStat.uid !== uid) {
    throw new TargetParseError(
      'protected request parent is not owned by the operator uid',
    );
  }
  if ((parentStat.mode & 0o077) !== 0) {
    throw new TargetParseError('protected request parent directory is not private');
  }
}

function readPrivateRequestFile(
  filePath: string,
  uid: number | undefined,
): string {
  assertPrivateAbsolutePath(filePath, uid);

  const linkStat = lstatSync(filePath);
  if (linkStat.isSymbolicLink()) {
    throw new TargetParseError('protected request file symlink refused');
  }

  const noFollow = constants.O_NOFOLLOW;
  const openFlags =
    typeof noFollow === 'number'
      ? constants.O_RDONLY | noFollow
      : constants.O_RDONLY;
  const fd = openSync(filePath, openFlags);

  try {
    const fileStat = fstatSync(fd);
    if (!fileStat.isFile()) {
      throw new TargetParseError('protected request path is not a regular file');
    }
    if (uid !== undefined && fileStat.uid !== uid) {
      throw new TargetParseError(
        'protected request file is not owned by the operator uid',
      );
    }
    if ((fileStat.mode & 0o077) !== 0) {
      throw new TargetParseError('protected request file permissions are not private');
    }
    if (fileStat.size > MAX_REQUEST_BYTES) {
      throw new TargetParseError('protected request file exceeds size limit');
    }

    const buffer = Buffer.alloc(fileStat.size);
    let offset = 0;
    while (offset < fileStat.size) {
      const bytesRead = readSync(fd, buffer, offset, fileStat.size - offset, offset);
      if (bytesRead === 0) {
        throw new TargetParseError('protected request file read was truncated');
      }
      offset += bytesRead;
    }
    return buffer.toString('utf8');
  } finally {
    closeSync(fd);
  }
}

function parseRequestJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new TargetParseError('protected request file is not valid JSON');
  }
}

function parseCli(argv: readonly string[]): Readonly<{
  command: string;
  targetPath: string;
  requestPath: string;
}> {
  if (argv.length < 5) {
    refuse('invalid-cli');
  }
  const command = argv[0];
  if (typeof command !== 'string' || command.length === 0) {
    refuse('invalid-cli');
  }

  let targetPath: string | undefined;
  let requestPath: string | undefined;
  for (let index = 1; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--target') {
      const value = argv[index + 1];
      if (typeof value !== 'string') {
        refuse('invalid-cli');
      }
      targetPath = value;
      index += 1;
      continue;
    }
    if (token === '--request') {
      const value = argv[index + 1];
      if (typeof value !== 'string') {
        refuse('invalid-cli');
      }
      requestPath = value;
      index += 1;
      continue;
    }
    refuse('invalid-cli');
  }

  if (targetPath === undefined || requestPath === undefined) {
    refuse('invalid-cli');
  }
  if (!isAbsolute(targetPath) || !isAbsolute(requestPath)) {
    refuse('invalid-cli');
  }

  return { command, targetPath, requestPath };
}

function operatorAuthority(
  target: ReturnType<typeof parseProtectedTargetFile>,
): OperatorAuthority {
  return Object.freeze({
    role: 'operator',
    target: target.identity,
    route: target.route,
    fixtureActivation: null,
    verifyAdmission: async () => {
      throw new Error('admission-refused');
    },
    verifyTerminal: async () => null,
    verifyLegacyFact: async () => ({ kind: 'unproved' as const }),
  });
}

function lookupClaimedDisabled(): never {
  throw new Error('lookup-disabled');
}

function emitCustodyResult(result: CustodyResult<unknown>): never {
  if (result.kind === 'ok') {
    succeed(result.value);
  }
  if (result.kind === 'refused' || result.kind === 'unknown') {
    refuse(result.code);
  }
  refuse('command-failed');
}

async function runCommand(
  command: string,
  targetPath: string,
  requestPath: string,
): Promise<void> {
  const uid = process.getuid?.();
  const target = parseProtectedTargetFile(
    targetPath,
    process.env,
    uid === undefined ? {} : { uid },
  );
  const requestText = readPrivateRequestFile(requestPath, uid);
  const requestJson = parseRequestJson(requestText);

  const parsedRequest = (() => {
    switch (command) {
      case 'inspect':
        return { command, request: inspectRequestSchema.parse(requestJson) };
      case 'publish-scope':
        return {
          command,
          request: publishScopeRequestSchema.parse(requestJson),
        };
      case 'bind-grant':
        return { command, request: bindGrantRequestSchema.parse(requestJson) };
      case 'close-abandoned':
        return {
          command,
          request: closeAbandonedRequestSchema.parse(requestJson),
        };
      case 'reconcile-claimed':
        return {
          command,
          request: reconcileClaimedRequestSchema.parse(requestJson),
        };
      default:
        refuse('invalid-cli');
    }
  })();

  const authority = operatorAuthority(target);
  const factory = createOperatorDatabaseFactory(target, () => {});
  const database = factory();

  try {
    const operator = createUsageCustodyOperator(
      database,
      authority,
      lookupClaimedDisabled,
    );

    switch (parsedRequest.command) {
      case 'inspect':
        emitCustodyResult(
          await operator.inspectOperation(parsedRequest.request.operationId),
        );
        return;
      case 'publish-scope':
        emitCustodyResult(
          await operator.publishScopeSnapshot({
            scope: parsedRequest.request.scope,
            scopeKey: parsedRequest.request.scopeKey,
            expectedRevision: parsedRequest.request.expectedRevision,
            snapshot: parsedRequest.request.snapshot,
          }),
        );
        return;
      case 'bind-grant':
        emitCustodyResult(await operator.bindGrant(parsedRequest.request));
        return;
      case 'close-abandoned':
        emitCustodyResult(
          await operator.closeAbandonedOperation(parsedRequest.request),
        );
        return;
      case 'reconcile-claimed':
        emitCustodyResult(
          await operator.reconcileClaimedAttempt(
            parsedRequest.request.operationId,
            parsedRequest.request.attemptId,
          ),
        );
        return;
      default:
        refuse('invalid-cli');
    }
  } finally {
    try {
      await database.close();
    } catch {
      // Suppress shutdown errors from reaching stdout.
    }
  }
}

export async function main(argv: readonly string[]): Promise<void> {
  const command = argv[0];
  if (
    typeof command !== 'string' ||
    command.length === 0 ||
    FORBIDDEN_COMMANDS.has(command) ||
    !ALLOWED_COMMANDS.has(command)
  ) {
    refuse('invalid-cli');
  }

  const { targetPath, requestPath } = parseCli(argv);

  try {
    await runCommand(command, targetPath, requestPath);
  } catch (error) {
    if (error instanceof TargetParseError) {
      refuse('invalid-target');
    }
    if (error instanceof z.ZodError) {
      refuse('invalid-request');
    }
    refuse('command-failed');
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  void main(process.argv.slice(2));
}