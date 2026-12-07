import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const environmentsRoot = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(environmentsRoot, '../..');

export const OPTIONAL_EXCLUDED_SERVICES = Object.freeze([
  'redis',
  'rabbitmq',
  'observability',
]);

/** @type {readonly string[]} */
export const PLATFORM_SERVICE_CATALOG = Object.freeze([
  'postgres',
  'object-storage',
  'temporal',
  'gateway',
  'redis',
  'rabbitmq',
  'observability',
]);

const SELECTION_ALIASES = new Set(['none', 'core', 'all']);

const DEV_SUPPORTED_SERVICES = new Set([
  'postgres',
  'object-storage',
  'temporal',
  'redis',
  'rabbitmq',
  'observability',
]);

/**
 * @typedef {{
 *   id: string,
 *   message: string,
 * }} PlatformRefusal
 */

/**
 * @param {'dev' | 'release'} profileId
 * @returns {string[]}
 */
function supportedServicesForProfile(profileId) {
  if (profileId === 'dev') {
    return PLATFORM_SERVICE_CATALOG.filter((id) =>
      DEV_SUPPORTED_SERVICES.has(id),
    );
  }
  return [...PLATFORM_SERVICE_CATALOG];
}

/**
 * @param {'dev' | 'release'} profileId
 * @returns {string[]}
 */
function coreServicesForProfile(profileId) {
  if (profileId === 'dev') {
    return ['postgres', 'object-storage', 'temporal'];
  }
  return ['postgres', 'object-storage', 'temporal', 'gateway'];
}

/**
 * @param {'dev' | 'release'} profileId
 * @param {string} [services]
 * @returns {{ ok: true, selected: string[] } | { ok: false, refusal: PlatformRefusal }}
 */
export function parsePlatformServiceSelection(profileId, services = 'core') {
  if (typeof services !== 'string') {
    return {
      ok: false,
      refusal: {
        id: 'invalid-services',
        message: 'services selection must be a string',
      },
    };
  }
  const trimmed = services.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      refusal: {
        id: 'invalid-services',
        message: 'services selection must not be empty',
      },
    };
  }

  const supported = new Set(supportedServicesForProfile(profileId));

  if (SELECTION_ALIASES.has(trimmed)) {
    let selected;
    if (trimmed === 'none') {
      selected = [];
    } else if (trimmed === 'core') {
      selected = coreServicesForProfile(profileId);
    } else {
      selected = supportedServicesForProfile(profileId);
    }
    return { ok: true, selected };
  }

  if (trimmed.includes(',')) {
    const parts = trimmed.split(',');
    if (parts.some((part) => part.trim() === '')) {
      return {
        ok: false,
        refusal: {
          id: 'invalid-services',
          message: 'explicit services list must not include empty tokens',
        },
      };
    }
    const tokens = parts.map((part) => part.trim());
    if (tokens.some((token) => SELECTION_ALIASES.has(token))) {
      return {
        ok: false,
        refusal: {
          id: 'invalid-services',
          message:
            'services selection cannot mix aliases with explicit services',
        },
      };
    }
    const seen = new Set();
    for (const token of tokens) {
      if (seen.has(token)) {
        return {
          ok: false,
          refusal: {
            id: 'invalid-services',
            message: `duplicate service in selection: ${token}`,
          },
        };
      }
      seen.add(token);
      if (!PLATFORM_SERVICE_CATALOG.includes(token)) {
        return {
          ok: false,
          refusal: {
            id: 'invalid-services',
            message: `unknown service: ${token}`,
          },
        };
      }
      if (!supported.has(token)) {
        return {
          ok: false,
          refusal: {
            id: 'unsupported-service',
            message: `${token} is not supported on profile ${profileId}`,
          },
        };
      }
    }
    const selected = PLATFORM_SERVICE_CATALOG.filter((id) => seen.has(id));
    return { ok: true, selected };
  }

  if (!PLATFORM_SERVICE_CATALOG.includes(trimmed)) {
    return {
      ok: false,
      refusal: {
        id: 'invalid-services',
        message: `unknown service: ${trimmed}`,
      },
    };
  }
  if (!supported.has(trimmed)) {
    return {
      ok: false,
      refusal: {
        id: 'unsupported-service',
        message: `${trimmed} is not supported on profile ${profileId}`,
      },
    };
  }
  return { ok: true, selected: [trimmed] };
}