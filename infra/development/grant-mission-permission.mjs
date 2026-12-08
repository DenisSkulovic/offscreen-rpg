// `pnpm dev:play grant-mission-permission …`: one immutable spending permission in authorization.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertLivePlayProvisioning,
  readPlayLiveAuthorization,
  validateLivePlayRoute,
  writePlayLiveAuthorization,
} from './config.mjs';
import { loadStoryPlayLive, promptYes } from './live-operator.mjs';

const root = process.cwd();

function fail(message) {
  console.error(`dev grant-mission-permission: ${message}`);
  process.exitCode = 1;
}

function parseArgs(argv) {
  const args = [...argv];
  let expiresAt;
  const filtered = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--expires' && args[i + 1]) {
      expiresAt = args[i + 1];
      i += 1;
    } else {
      filtered.push(args[i]);
    }
  }
  return { args: filtered, expiresAt };
}

function defaultPermissionExpiry() {
  const ms = Date.now() + 26 * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

function phaseFromPolicy(policy, purpose) {
  return {
    capMicrousd: policy[purpose].capMicrousd,
    maxPhysicalDispatches: policy[purpose].maxPhysicalDispatches,
  };
}

function buildPhaseMaxima(policy, missionKind) {
  if (missionKind === 'begin') {
    return {
      initialization: phaseFromPolicy(policy, 'initialization'),
      opening: phaseFromPolicy(policy, 'opening'),
    };
  }
  const continuation = phaseFromPolicy(policy, 'continuation');
  if (missionKind === 'diagnostic') {
    return {
      continuation: {
        capMicrousd: continuation.capMicrousd,
        maxPhysicalDispatches: 1,
      },
    };
  }
  return { continuation };
}

async function main() {
  const { args, expiresAt: expiresFlag } = parseArgs(process.argv.slice(2));
  const [mode, ...rest] = args;
  if (!mode || !['begin', 'diagnostic', 'continuation'].includes(mode)) {
    throw new Error(
      'usage: grant-mission-permission <begin|diagnostic|continuation> … [--expires <iso>]',
    );
  }
  assertLivePlayProvisioning(root);
  const { route, priceDigest } = await validateLivePlayRoute(root);
  const missionKind = mode === 'begin' ? 'begin' : mode;
  const {
    storyLiveAuthorizationSchema,
    writerAdmissionPolicy,
    readLocalLiveAuthority,
    selectionDigest,
    commandSelectionDigest,
  } = await loadStoryPlayLive(root);
  const policy = writerAdmissionPolicy(route);
  const existing = readPlayLiveAuthorization(root);
  if (existing.spendingPermission !== undefined) {
    throw new Error(
      'spending permission is already present; remove it manually before issuing another',
    );
  }
  const digest =
    mode === 'begin'
      ? (() => {
          const path = rest[0];
          if (!path) {
            throw new Error(
              'usage: grant-mission-permission begin <launch-selection.json>',
            );
          }
          return selectionDigest(JSON.parse(readFileSync(path, 'utf8')));
        })()
      : (() => {
          const [storyId, path] = rest;
          if (!storyId || !path) {
            throw new Error(
              `usage: grant-mission-permission ${mode} <story-id> <command.json>`,
            );
          }
          return commandSelectionDigest(
            storyId,
            JSON.parse(readFileSync(path, 'utf8')),
          );
        })();

  const expiresAt = expiresFlag ?? defaultPermissionExpiry();
  const spendingPermission = {
    permissionId: randomUUID(),
    missionKind,
    selectionDigest: digest,
    expiresAt,
    phaseMaxima: buildPhaseMaxima(policy, missionKind),
  };
  const authorization = storyLiveAuthorizationSchema.parse({
    sponsorship: existing.sponsorship,
    spendingPermission,
  });

  const envProbe = {
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    MODELS_TRANSPORT: 'live',
    WRITER_ROUTE: JSON.stringify(route),
    STORY_LIVE_AUTHORIZATION: JSON.stringify(authorization),
  };
  readLocalLiveAuthority(envProbe, policy);

  console.log('Single-mission spending permission (not yet written):');
  console.log('Mission kind:', missionKind);
  console.log('Permission id:', spendingPermission.permissionId);
  console.log('Actor:', authorization.sponsorship.actorId);
  console.log('Account:', authorization.sponsorship.accountId);
  console.log('Lane:', authorization.sponsorship.laneId);
  console.log('Model:', `${route.providerId}/${route.modelId}`);
  console.log('Route:', `${route.routeId}@${route.routeVersion}`);
  console.log('Price digest:', priceDigest);
  console.log('Selection digest:', digest);
  console.log('Expires at (UTC):', expiresAt);
  console.log('Sponsorship expires at:', authorization.sponsorship.expiresAt);
  console.log('Phase maxima:', JSON.stringify(spendingPermission.phaseMaxima, null, 2));
  if (missionKind === 'begin') {
    console.log('Note: generated Begin requires opening policy continue.');
  }

  const approved =
    process.env.OFFSCREEN_LIVE_PERMISSION_APPROVE === '1' ||
    (await promptYes('Write this spending permission to authorization file?'));
  if (!approved) {
    throw new Error('operator did not confirm permission issuance');
  }
  writePlayLiveAuthorization(root, authorization);
  console.log(
    `Permission written to .env.play.authorization.json. Restart pnpm dev.`,
  );
}

main().catch((error) => fail(error.message));