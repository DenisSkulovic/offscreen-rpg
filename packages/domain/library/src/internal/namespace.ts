import { S3Client } from '@aws-sdk/client-s3';
import { DocumentVersioning } from '@offscreen/document-versioning';
import { S3ObjectStorage } from '@offscreen/object-storage';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import type { Sha256, UUID } from '../contracts/index.js';
import type { NamespaceConfig, NamespaceRef } from '../server/access.js';
import { LibraryError } from '../server/capture.js';
import { commitmentNamespace } from '../server/identity-codec.js';

const MAX_SCOPES = 8;

export const PINNED_NODE_HTTP_HANDLER_OPTIONS = {
  connectionTimeout: 2000,
  requestTimeout: 5000,
  socketTimeout: 5000,
  throwOnRequestTimeout: true,
} as const;

export type NodeHttpHandlerPinStatus =
  | Readonly<{ accepted: true }>
  | Readonly<{ accepted: false; error: string }>;

export function verifyPinnedNodeHttpHandlerOptions(): NodeHttpHandlerPinStatus {
  try {
    const probe = new NodeHttpHandler({ ...PINNED_NODE_HTTP_HANDLER_OPTIONS });
    probe.destroy();
    return { accepted: true };
  } catch (error) {
    return { accepted: false, error: String(error) };
  }
}

export type NamespaceDescriptorTuple = readonly [
  'library.namespace.v1',
  UUID,
  string,
  string,
  string,
  true,
  '',
];

export type OriginEvent = Readonly<{
  scopeId: UUID;
  sequence: number;
  event: 'send-start' | 'send-settled' | 'body-terminal';
  method: 'GET' | 'PUT' | 'HEAD' | 'other';
}>;

type ScopeBinding = Readonly<{
  deploymentId: UUID;
  endpoint: string;
  region: string;
  bucket: string;
  canonical: string;
  digest: Sha256;
}>;

type ScopeRuntime = Readonly<{
  binding: ScopeBinding;
  handler: ObservedNodeHttpHandler;
  versioning: DocumentVersioning;
}>;

function classifyMethod(method: string | undefined): OriginEvent['method'] {
  switch ((method ?? '').toUpperCase()) {
    case 'GET':
      return 'GET';
    case 'PUT':
      return 'PUT';
    case 'HEAD':
      return 'HEAD';
    default:
      return 'other';
  }
}

function attachBodyTerminal(
  body: unknown,
  emit: () => void,
): void {
  if (body == null || typeof body !== 'object') {
    emit();
    return;
  }
  const stream = body as {
    readableEnded?: boolean;
    destroyed?: boolean;
    on?: (event: string, listener: () => void) => void;
    once?: (event: string, listener: () => void) => void;
  };
  if (stream.readableEnded || stream.destroyed) {
    emit();
    return;
  }
  if (typeof stream.once === 'function') {
    let done = false;
    const terminal = () => {
      if (done) return;
      done = true;
      emit();
    };
    stream.once('end', terminal);
    stream.once('close', terminal);
    return;
  }
  emit();
}

class ObservedNodeHttpHandler extends NodeHttpHandler {
  constructor(
    private readonly scopeId: UUID,
    private readonly sequence: { value: number },
    private readonly observeOrigin: ((event: OriginEvent) => void) | undefined,
  ) {
    super({ ...PINNED_NODE_HTTP_HANDLER_OPTIONS });
  }

  override handle(
    request: Parameters<NodeHttpHandler['handle']>[0],
    options?: Parameters<NodeHttpHandler['handle']>[1],
  ): ReturnType<NodeHttpHandler['handle']> {
    const method = classifyMethod(request.method);
    const sequence = ++this.sequence.value;
    this.emitEvent('send-start', method, sequence);
    return super.handle(request, options).then(
      (result) => {
        this.emitEvent('send-settled', method, sequence);
        attachBodyTerminal(result.response.body, () => {
          this.emitEvent('body-terminal', method, sequence);
        });
        return result;
      },
      (error) => {
        this.emitEvent('send-settled', method, sequence);
        throw error;
      },
    );
  }

  private emitEvent(
    event: OriginEvent['event'],
    method: OriginEvent['method'],
    sequence: number,
  ): void {
    if (!this.observeOrigin) return;
    try {
      this.observeOrigin({ scopeId: this.scopeId, sequence, event, method });
    } catch {
      // Observer failures must not affect routing.
    }
  }
}

function parseDescriptor(descriptor: NamespaceDescriptorTuple): ScopeBinding {
  if (!Array.isArray(descriptor) || descriptor.length !== 7) {
    throw new LibraryError('invalid-input');
  }
  const [tag, deploymentId, endpoint, region, bucket, forcePathStyle, suffix] =
    descriptor;
  if (tag !== 'library.namespace.v1' || forcePathStyle !== true || suffix !== '') {
    throw new LibraryError('invalid-input');
  }
  if (
    typeof deploymentId !== 'string' ||
    typeof endpoint !== 'string' ||
    typeof region !== 'string' ||
    typeof bucket !== 'string'
  ) {
    throw new LibraryError('invalid-input');
  }
  const commitment = commitmentNamespace({ deploymentId, endpoint, region, bucket });
  if (commitment.canonical !== JSON.stringify(descriptor)) {
    throw new LibraryError('invalid-input');
  }
  return {
    deploymentId,
    endpoint,
    region,
    bucket,
    canonical: commitment.canonical,
    digest: commitment.digest,
  };
}

function trustedBinding(
  config: NamespaceConfig,
  binding: ScopeBinding,
): ScopeBinding {
  if (
    config.deploymentId !== binding.deploymentId ||
    config.endpoint !== binding.endpoint ||
    config.region !== binding.region ||
    config.bucket !== binding.bucket
  ) {
    throw new LibraryError('conflict');
  }
  return binding;
}

function captureCredentials(config: NamespaceConfig) {
  return {
    accessKeyId: config.credentials.accessKeyId,
    secretAccessKey: config.credentials.secretAccessKey,
    ...(config.credentials.sessionToken
      ? { sessionToken: config.credentials.sessionToken }
      : {}),
  };
}

export type NamespaceResolver = Readonly<{
  resolveNamespace: (
    ref: NamespaceRef,
    descriptor: NamespaceDescriptorTuple,
  ) => DocumentVersioning;
  close: () => void;
}>;

/**
 * Deep-detach and freeze namespace configuration, then validate each
 * configured descriptor synchronously (no client, handler or I/O).
 */
export function detachNamespaceConfigs(
  configs: readonly NamespaceConfig[],
): readonly NamespaceConfig[] {
  if (!Array.isArray(configs)) {
    throw new LibraryError('invalid-input');
  }
  const detached = configs.map((config): NamespaceConfig => {
    const credentials = config?.credentials;
    if (
      typeof config?.scopeId !== 'string' ||
      typeof config.deploymentId !== 'string' ||
      typeof config.endpoint !== 'string' ||
      typeof config.region !== 'string' ||
      typeof config.bucket !== 'string' ||
      typeof credentials?.accessKeyId !== 'string' ||
      typeof credentials.secretAccessKey !== 'string' ||
      (credentials.sessionToken !== undefined &&
        typeof credentials.sessionToken !== 'string')
    ) {
      throw new LibraryError('invalid-input');
    }
    return Object.freeze({
      scopeId: config.scopeId,
      deploymentId: config.deploymentId,
      endpoint: config.endpoint,
      region: config.region,
      bucket: config.bucket,
      credentials: Object.freeze({
        accessKeyId: credentials.accessKeyId,
        secretAccessKey: credentials.secretAccessKey,
        ...(credentials.sessionToken !== undefined
          ? { sessionToken: credentials.sessionToken }
          : {}),
      }),
    });
  });
  const scopes = new Set<string>();
  const pairs = new Set<string>();
  for (const config of detached) {
    // Throws invalid-input for any non-canonical descriptor field.
    commitmentNamespace({
      deploymentId: config.deploymentId,
      endpoint: config.endpoint,
      region: config.region,
      bucket: config.bucket,
    });
    if (scopes.has(config.scopeId)) {
      throw new LibraryError('conflict');
    }
    scopes.add(config.scopeId);
    const pair = JSON.stringify([config.deploymentId, config.bucket]);
    if (pairs.has(pair)) {
      throw new LibraryError('conflict');
    }
    pairs.add(pair);
  }
  return Object.freeze(detached);
}

export function createNamespaceResolver(
  inputConfigs: readonly NamespaceConfig[],
  observeOrigin?: (event: OriginEvent) => void,
): NamespaceResolver {
  const trustedConfigs = detachNamespaceConfigs(inputConfigs);
  const trustedByScope = new Map<UUID, NamespaceConfig>();
  for (const config of trustedConfigs) {
    trustedByScope.set(config.scopeId, config);
  }

  const runtimes = new Map<UUID, ScopeRuntime>();
  const handlers: ObservedNodeHttpHandler[] = [];

  const resolveNamespace = (
    ref: NamespaceRef,
    descriptor: NamespaceDescriptorTuple,
  ): DocumentVersioning => {
    const parsed = parseDescriptor(descriptor);
    if (ref.namespaceDigest !== parsed.digest) {
      throw new LibraryError('invalid-input');
    }
    const config = trustedByScope.get(ref.storageScopeId);
    if (!config) {
      throw new LibraryError('conflict');
    }
    const binding = trustedBinding(config, parsed);

    const scopeId = ref.storageScopeId;
    const existing = runtimes.get(scopeId);
    if (existing) {
      if (existing.binding.canonical !== binding.canonical) {
        throw new LibraryError('conflict');
      }
      return existing.versioning;
    }

    if (runtimes.size >= MAX_SCOPES) {
      throw new LibraryError('limit-exceeded');
    }

    const handler = new ObservedNodeHttpHandler(
      scopeId,
      { value: 0 },
      observeOrigin,
    );
    handlers.push(handler);

    const client = new S3Client({
      region: binding.region,
      endpoint: binding.endpoint,
      forcePathStyle: true,
      credentials: captureCredentials(config),
      maxAttempts: 1,
      requestHandler: handler,
    });

    const store = new S3ObjectStorage({
      bucket: binding.bucket,
      region: binding.region,
      endpoint: binding.endpoint,
      forcePathStyle: true,
      prefix: '',
      client,
    });

    const versioning = new DocumentVersioning(store);
    const runtime: ScopeRuntime = { binding, handler, versioning };
    runtimes.set(scopeId, runtime);
    return versioning;
  };

  const close = () => {
    for (const handler of handlers) {
      handler.destroy();
    }
    handlers.length = 0;
  };

  return { resolveNamespace, close };
}