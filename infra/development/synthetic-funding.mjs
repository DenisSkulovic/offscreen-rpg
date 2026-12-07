// Synthetic (no money) funding through the Usage operator commands, shared by the e2e stack and
// `pnpm dev:play fund`. The caller supplies Usage's operator command bound to its own database.
import { createHash, randomUUID } from 'node:crypto';

const operatorCommand = (execute, operatorId, reason) => async (command) => {
  const result = await execute({
    operatorId,
    reason,
    evidenceDigest: createHash('sha256').update(randomUUID()).digest('hex'),
    ...command,
  });
  if (result.status !== 'applied')
    throw new Error(`usage ${String(command.kind)}: ${result.status}`);
};

const lifetime = (key, limitMicrousd) => ({
  key,
  limitMicrousd,
  window: { kind: 'lifetime' },
});

export async function createLane(
  { execute, operatorId, reason },
  route,
  laneId,
) {
  const run = operatorCommand(execute, operatorId, reason);
  const { routeId, routeVersion, providerId, modelId } = route;
  await run({
    kind: 'create_lane',
    commandId: laneId,
    issuer: route.issuer,
    billingNamespace: route.billingNamespace,
  });
  await run({
    kind: 'configure_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: '1',
    routeApprovals: [{ routeId, routeVersion, providerId, modelId }],
    disable: false,
  });
  await run({
    kind: 'publish_policy',
    commandId: randomUUID(),
    laneId,
    scopeKind: 'platform',
    scopeKey: 'platform',
    expectedRevision: '0',
    rules: [
      lifetime('p-life', '1000000000'),
      {
        key: 'p-day',
        limitMicrousd: '1000000000',
        window: { kind: 'local_day', zone: 'Europe/Vilnius' },
      },
    ],
  });
  await run({
    kind: 'resume_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: '2',
  });
}

/** An enabled payer with a sponsored lifetime allowance for one signed-up user. */
export async function createSponsoredAccount(
  { execute, operatorId, reason },
  { accountId, userId, laneId },
) {
  const run = operatorCommand(execute, operatorId, reason);
  await run({
    kind: 'create_account',
    commandId: accountId,
    accountKey: `acct-${accountId}`,
    ownerUserId: userId,
    laneId,
  });
  await run({
    kind: 'control_account',
    commandId: randomUUID(),
    accountId,
    laneId,
    expectedRevision: '1',
    enabled: true,
  });
  await run({
    kind: 'publish_policy',
    commandId: randomUUID(),
    laneId,
    scopeKind: 'account',
    scopeKey: accountId,
    expectedRevision: '0',
    rules: [lifetime('sponsored-lifetime', '20000000')],
  });
}
