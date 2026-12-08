import { readKindProfile } from '../../clusters/kind/manager/config.mjs';

/** @typedef {'release'} PlatformProfileId */

const PLATFORM_HOME = Object.freeze({
  release: Object.freeze({
    storageClass: 'local-path',
    ownerLabel: 'offscreen.rpg',
    ownerValue: 'disposable',
    namespaces: Object.freeze({
      postgres: 'lab-postgres',
      temporal: 'lab-temporal',
      objectStorage: 'lab-objects',
      redis: 'lab-a',
      rabbitmq: 'offscreen-rabbitmq',
      observability: 'offscreen-observability',
    }),
  }),
});

/**
 * @param {PlatformProfileId} profileId
 */
export function readPlatformProfile(profileId) {
  if (profileId !== 'release') {
    throw new Error(`unsupported platform profile: ${profileId}`);
  }
  const kind = readKindProfile(profileId);
  const home = PLATFORM_HOME[profileId];
  return {
    id: profileId,
    clusterName: kind.clusterName,
    contextName: kind.contextName,
    storageClass: home.storageClass,
    ownerLabel: home.ownerLabel,
    ownerValue: home.ownerValue,
    namespaces: {
      postgres: home.namespaces.postgres,
      temporal: home.namespaces.temporal,
      objectStorage: home.namespaces.objectStorage,
      redis: home.namespaces.redis ?? null,
      rabbitmq: home.namespaces.rabbitmq,
      observability: home.namespaces.observability,
    },
  };
}
