import { Context } from '@temporalio/activity';
import { AiSdkPlugin } from '@temporalio/vercel-ai-sdk';

import {
  createGuardedProvider,
  type GuardObservation,
  type GuardedClock,
  type GuardedProviderConfig,
} from './execution/guarded-model.js';
import type { RuntimeCustody } from './execution/guard-contract.js';

const FIXTURE_CREDENTIAL = 'if-e1-provider-free-fixture' as const;

export type { GuardObservation };

export type GuardedPluginConfig = Readonly<{
  custody: RuntimeCustody;
  namespaceId: string;
  namespaceName: string;
  credential: string;
  fetchFn: typeof fetch;
  readContext?: () => Context;
  observe?: (event: GuardObservation) => void;
}>;

export type FixtureGuardConfig = Readonly<{
  custody: RuntimeCustody;
  namespaceId: string;
  namespaceName: string;
  fakeFetch: typeof fetch;
  clock: GuardedClock;
  readContext?: () => Context;
  observe?: (event: GuardObservation) => void;
}>;

function refusal(code: string): Error {
  const error = new Error(code);
  error.name = 'GuardModelRefusal';
  return error;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isCallable(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === 'function';
}

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') {
      deepFreeze(child as object);
    }
  }
  return Object.freeze(value);
}

function validateTrustedNative(
  namespaceId: string,
  namespaceName: string,
): TrustedNativeBindingConfig {
  if (!isNonEmptyString(namespaceId) || !isNonEmptyString(namespaceName)) {
    throw refusal('identity-mismatch');
  }
  return Object.freeze({ namespaceId, namespaceName });
}

type TrustedNativeBindingConfig = Readonly<{
  namespaceId: string;
  namespaceName: string;
}>;

function pickOptionalPorts(config: {
  readContext?: (() => Context) | undefined;
  observe?: ((event: GuardObservation) => void) | undefined;
}): {
  readContext?: () => Context;
  observe?: (event: GuardObservation) => void;
} {
  const ports: {
    readContext?: () => Context;
    observe?: (event: GuardObservation) => void;
  } = {};
  if (config.readContext !== undefined) {
    ports.readContext = config.readContext;
  }
  if (config.observe !== undefined) {
    ports.observe = config.observe;
  }
  return ports;
}

function optionalPorts<T extends object>(
  base: T,
  ports: {
    readContext?: () => Context;
    observe?: (event: GuardObservation) => void;
  },
): T & typeof ports {
  return deepFreeze({
    ...base,
    ...ports,
  }) as T & typeof ports;
}

function providerConfigFromGuarded(
  config: GuardedPluginConfig,
): GuardedProviderConfig {
  return optionalPorts(
    {
      custody: config.custody,
      trustedNative: validateTrustedNative(config.namespaceId, config.namespaceName),
      credential: config.credential,
      fetchFn: config.fetchFn,
      clock: deepFreeze({
        wallMs: Date.now,
        monotonicMs: performance.now,
      }),
    },
    pickOptionalPorts(config),
  );
}

function providerConfigFromFixture(
  config: FixtureGuardConfig,
): GuardedProviderConfig {
  if (!isCallable(config.fakeFetch)) {
    throw refusal('invalid-binding');
  }
  if (!isCallable(config.clock.wallMs) || !isCallable(config.clock.monotonicMs)) {
    throw refusal('invalid-binding');
  }
  return optionalPorts(
    {
      custody: config.custody,
      trustedNative: validateTrustedNative(config.namespaceId, config.namespaceName),
      credential: FIXTURE_CREDENTIAL,
      fetchFn: config.fakeFetch,
      clock: deepFreeze({
        wallMs: config.clock.wallMs,
        monotonicMs: config.clock.monotonicMs,
      }),
    },
    pickOptionalPorts(config),
  );
}

function validateGuardedPluginConfig(raw: GuardedPluginConfig): GuardedPluginConfig {
  if (raw.custody === null || typeof raw.custody !== 'object') {
    throw refusal('invalid-binding');
  }
  if (!isNonEmptyString(raw.credential)) {
    throw refusal('invalid-binding');
  }
  if (!isCallable(raw.fetchFn)) {
    throw refusal('invalid-binding');
  }
  validateTrustedNative(raw.namespaceId, raw.namespaceName);
  return optionalPorts(
    {
      custody: raw.custody,
      namespaceId: raw.namespaceId,
      namespaceName: raw.namespaceName,
      credential: raw.credential,
      fetchFn: raw.fetchFn,
    },
    pickOptionalPorts(raw),
  );
}

function validateFixtureGuardConfig(raw: FixtureGuardConfig): FixtureGuardConfig {
  if (raw.custody === null || typeof raw.custody !== 'object') {
    throw refusal('invalid-binding');
  }
  if (!isCallable(raw.fakeFetch)) {
    throw refusal('invalid-binding');
  }
  if (
    raw.clock === null ||
    typeof raw.clock !== 'object' ||
    !isCallable(raw.clock.wallMs) ||
    !isCallable(raw.clock.monotonicMs)
  ) {
    throw refusal('invalid-binding');
  }
  validateTrustedNative(raw.namespaceId, raw.namespaceName);
  return optionalPorts(
    {
      custody: raw.custody,
      namespaceId: raw.namespaceId,
      namespaceName: raw.namespaceName,
      fakeFetch: raw.fakeFetch,
      clock: deepFreeze({
        wallMs: raw.clock.wallMs,
        monotonicMs: raw.clock.monotonicMs,
      }),
    },
    pickOptionalPorts(raw),
  );
}

function createPlugin(config: GuardedProviderConfig): AiSdkPlugin {
  return new AiSdkPlugin({
    modelProvider: createGuardedProvider(config),
    async download(): Promise<never> {
      throw refusal('download-refused');
    },
  });
}

/** Narrow production guarded plugin factory; caller supplies trusted custody and fetch. */
export function createGuardedPlugin(rawConfig: GuardedPluginConfig): AiSdkPlugin {
  const config = validateGuardedPluginConfig(rawConfig);
  return createPlugin(providerConfigFromGuarded(config));
}

/** Private fixture composition; import from compiled plugin module only in tests. */
export function createFixtureGuardedPlugin(
  rawConfig: FixtureGuardConfig,
): AiSdkPlugin {
  const config = validateFixtureGuardConfig(rawConfig);
  return createPlugin(providerConfigFromFixture(config));
}