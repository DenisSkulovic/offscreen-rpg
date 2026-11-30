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
  verifyNativeTerminal,
  type NativeTemporalClient,
} from './native-evidence.js';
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

export type CommandOutcome =
  | Readonly<{ kind: 'ok'; value: unknown }>
  | Readonly<{ kind: 'refused'; code: string }>;

class CliRefusal extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

function writeOutput(output: CommandOutcome): void {
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

function refuse(code: string): never {
  throw new CliRefusal(code);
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

type OperatorDatabase = ReturnType<ReturnType<typeof createOperatorDatabaseFactory>>;
type OperatorPort = ReturnType<typeof createUsageCustodyOperator>;

export type NativeClientHandle = Readonly<{
  client: NativeTemporalClient;
  close: () => Promise<void>;
}>;

/**
 * Injected dependencies. The shipped entrypoint passes none: provider lookup is
 * disabled and no native client exists, so only DB-deadline closure is possible.
 */
export type CliDependencies = Readonly<{
  env?: Record<string, string | undefined>;
  createDatabase?: (
    target: ReturnType<typeof parseProtectedTargetFile>,
  ) => OperatorDatabase;
  createOperator?: (
    database: OperatorDatabase,
    authority: OperatorAuthority,
    lookupClaimed: Parameters<typeof createUsageCustodyOperator>[2],
  ) => OperatorPort;
  openNativeClient?: () => Promise<NativeClientHandle>;
  lookupClaimed?: Parameters<typeof createUsageCustodyOperator>[2];
}>;

function lookupClaimedDisabled(): never {
  throw new Error('lookup-disabled');
}

function operatorAuthority(
  target: ReturnType<typeof parseProtectedTargetFile>,
  verifyTerminal: OperatorAuthority['verifyTerminal'],
): OperatorAuthority {
  return Object.freeze({
    role: 'operator',
    target: target.identity,
    route: target.route,
    fixtureActivation: null,
    verifyAdmission: async () => {
      throw new Error('admission-refused');
    },
    verifyTerminal,
    verifyLegacyFact: async () => ({ kind: 'unproved' as const }),
  });
}

function outcomeFromCustody(result: CustodyResult<unknown>): CommandOutcome {
  if (result.kind === 'ok') {
    return { kind: 'ok', value: sanitizeOutput(result.value) };
  }
  if (result.kind === 'refused' || result.kind === 'unknown') {
    return { kind: 'refused', code: result.code };
  }
  return { kind: 'refused', code: 'command-failed' };
}

function parseRequest(command: string, requestJson: unknown) {
  switch (command) {
    case 'inspect':
      return { command, request: inspectRequestSchema.parse(requestJson) } as const;
    case 'publish-scope':
      return {
        command,
        request: publishScopeRequestSchema.parse(requestJson),
      } as const;
    case 'bind-grant':
      return { command, request: bindGrantRequestSchema.parse(requestJson) } as const;
    case 'close-abandoned':
      return {
        command,
        request: closeAbandonedRequestSchema.parse(requestJson),
      } as const;
    case 'reconcile-claimed':
      return {
        command,
        request: reconcileClaimedRequestSchema.parse(requestJson),
      } as const;
    default:
      return refuse('invalid-cli');
  }
}

async function dispatchCommand(
  operator: OperatorPort,
  parsed: ReturnType<typeof parseRequest>,
): Promise<CommandOutcome> {
  switch (parsed.command) {
    case 'inspect':
      return outcomeFromCustody(
        await operator.inspectOperation(parsed.request.operationId),
      );
    case 'publish-scope':
      return outcomeFromCustody(
        await operator.publishScopeSnapshot({
          scope: parsed.request.scope,
          scopeKey: parsed.request.scopeKey,
          expectedRevision: parsed.request.expectedRevision,
          snapshot: parsed.request.snapshot,
        }),
      );
    case 'bind-grant':
      return outcomeFromCustody(await operator.bindGrant(parsed.request));
    case 'close-abandoned':
      return outcomeFromCustody(
        await operator.closeAbandonedOperation(parsed.request),
      );
    case 'reconcile-claimed':
      return outcomeFromCustody(
        await operator.reconcileClaimedAttempt(
          parsed.request.operationId,
          parsed.request.attemptId,
        ),
      );
  }
}

async function runCommand(
  command: string,
  targetPath: string,
  requestPath: string,
  deps: CliDependencies,
): Promise<CommandOutcome> {
  const uid = process.getuid?.();
  const target = parseProtectedTargetFile(
    targetPath,
    deps.env ?? process.env,
    uid === undefined ? {} : { uid },
  );
  const requestText = readPrivateRequestFile(requestPath, uid);
  const parsed = parseRequest(command, parseRequestJson(requestText));

  // Native client is opened lazily, only when terminal evidence is needed.
  let nativeHandle: NativeClientHandle | null = null;
  const verifyTerminal: OperatorAuthority['verifyTerminal'] = async (binding) => {
    if (deps.openNativeClient === undefined) {
      return null;
    }
    try {
      nativeHandle ??= await deps.openNativeClient();
    } catch {
      return null;
    }
    return verifyNativeTerminal(nativeHandle.client, binding);
  };

  const authority = operatorAuthority(target, verifyTerminal);
  const database: OperatorDatabase = (
    deps.createDatabase ??
    ((parsedTarget) => createOperatorDatabaseFactory(parsedTarget, () => {})())
  )(target);

  try {
    const operator = (deps.createOperator ?? createUsageCustodyOperator)(
      database,
      authority,
      deps.lookupClaimed ?? lookupClaimedDisabled,
    );
    return await dispatchCommand(operator, parsed);
  } finally {
    try {
      await database.close();
    } catch {
      // Suppress shutdown errors from reaching stdout.
    }
    if (nativeHandle !== null) {
      try {
        await (nativeHandle as NativeClientHandle).close();
      } catch {
        // Suppress shutdown errors from reaching stdout.
      }
    }
  }
}

/** Runs one command and returns a structured outcome; never exits or prints. */
export async function runCliCommand(
  argv: readonly string[],
  deps: CliDependencies = {},
): Promise<CommandOutcome> {
  try {
    const command = argv[0];
    if (
      typeof command !== 'string' ||
      command.length === 0 ||
      FORBIDDEN_COMMANDS.has(command) ||
      !ALLOWED_COMMANDS.has(command)
    ) {
      return refuse('invalid-cli');
    }
    const { targetPath, requestPath } = parseCli(argv);
    return await runCommand(command, targetPath, requestPath, deps);
  } catch (error) {
    if (error instanceof CliRefusal) {
      return { kind: 'refused', code: error.code };
    }
    if (error instanceof TargetParseError) {
      return { kind: 'refused', code: 'invalid-target' };
    }
    if (error instanceof z.ZodError) {
      return { kind: 'refused', code: 'invalid-request' };
    }
    return { kind: 'refused', code: 'command-failed' };
  }
}

/** Entrypoint: all resources are closed before the result is emitted. */
export async function main(
  argv: readonly string[],
  deps: CliDependencies = {},
): Promise<void> {
  const outcome = await runCliCommand(argv, deps);
  writeOutput(outcome);
  process.exitCode = outcome.kind === 'ok' ? 0 : 1;
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  void main(process.argv.slice(2));
}