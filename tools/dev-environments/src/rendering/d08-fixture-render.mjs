import { deriveDevNamespace } from '../domain/dev-worktree-registry.mjs';
import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
  encodeD08Handoff,
} from '../domain/d08-fixture.mjs';

/**
 * Pure post-render transform of the canonical development graph (no Helm
 * schema change). `cold-zero` only sets the API and web replicas to 0;
 * `enabled` adds only the closed D08 env and launch annotation. Every failure
 * is one static refusal; no partial graph and no identifiers in the message.
 */

const RESERVED_ENV = [
  D08_API_ENV,
  D08_WEB_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
];
const ROLES = [
  { deployment: 'game-api', container: 'api' },
  { deployment: 'game-web', container: 'web' },
];

function refuse() {
  const error = new Error('D08 fixture render refused');
  error.code = 'd08-render';
  return error;
}

const clone = (value) => JSON.parse(JSON.stringify(value));

function same(a, b) {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, canonical(v[k])]),
    );
  return v;
}

function isObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Locate exactly one canonical Deployment per role, or refuse. */
function locate(documents, namespace, slotId) {
  const found = {};
  for (const role of ROLES) {
    const matches = documents.filter(
      (d) => d?.kind === 'Deployment' && d.metadata?.name === role.deployment,
    );
    if (matches.length !== 1) throw refuse();
    const doc = matches[0];
    const containers = doc.spec?.template?.spec?.containers;
    if (
      doc.apiVersion !== 'apps/v1' ||
      doc.metadata.namespace !== namespace ||
      doc.metadata.labels?.['offscreen.dev/slot'] !== slotId ||
      doc.metadata.labels?.['offscreen.dev/owner'] !== 'offscreen-dev' ||
      doc.spec.selector?.matchLabels?.app !== role.deployment ||
      doc.spec.selector.matchLabels['offscreen.dev/slot'] !== slotId ||
      doc.spec.template.metadata?.labels?.app !== role.deployment ||
      !Number.isInteger(doc.spec.replicas) ||
      doc.spec.replicas < 1 ||
      !Array.isArray(containers) ||
      containers.length !== 1 ||
      containers[0].name !== role.container ||
      !Array.isArray(containers[0].env) ||
      containers[0].env.some((e) => RESERVED_ENV.includes(e?.name)) ||
      doc.spec.template.metadata.annotations?.[D08_LAUNCH_ANNOTATION] !==
        undefined ||
      doc.metadata.annotations?.[D08_LAUNCH_ANNOTATION] !== undefined
    )
      throw refuse();
    found[role.container] = doc;
  }
  return found;
}

/**
 * @param {Array<Record<string, any>>} documents canonical development graph
 * @param {Record<string, any> | null} handoff S1-verified handoff (enabled) or null (cold-zero)
 * @param {'enabled' | 'cold-zero'} mode
 */
export function renderD08FixtureDocuments(documents, handoff, mode) {
  if (!Array.isArray(documents) || (mode !== 'enabled' && mode !== 'cold-zero'))
    throw refuse();
  const baseline = clone(documents);
  const out = clone(documents);

  /** @type {string} */
  let slotId;
  if (mode === 'cold-zero') {
    if (handoff !== null) throw refuse();
    const slot = documents.find(
      (d) => d?.kind === 'Deployment' && d.metadata?.name === 'game-api',
    )?.metadata?.labels?.['offscreen.dev/slot'];
    if (typeof slot !== 'string') throw refuse();
    slotId = slot;
  } else {
    if (!isObject(handoff)) throw refuse();
    try {
      encodeD08Handoff(handoff);
    } catch {
      throw refuse();
    }
    slotId = handoff.slotId;
  }
  const namespace = deriveDevNamespace(slotId);
  const roles = locate(out, namespace, slotId);
  locate(baseline, namespace, slotId);

  if (mode === 'cold-zero') {
    roles.api.spec.replicas = 0;
    roles.web.spec.replicas = 0;
  } else {
    const portText = String(handoff.gamePort);
    const apiContainer = roles.api.spec.template.spec.containers[0];
    const webContainer = roles.web.spec.template.spec.containers[0];
    apiContainer.env.push(
      {
        name: D08_API_ENV,
        value: JSON.stringify({
          version: 1,
          slotId,
          alphaAccountId: handoff.alphaAccountId,
          betaAccountId: handoff.betaAccountId,
        }),
      },
      {
        name: D08_NAMESPACE_ENV,
        valueFrom: {
          fieldRef: { apiVersion: 'v1', fieldPath: 'metadata.namespace' },
        },
      },
      { name: D08_PORT_ENV, value: portText },
    );
    webContainer.env.push({
      name: D08_WEB_ENV,
      value: JSON.stringify({ version: 1, slotId }),
    });
    for (const doc of [roles.api, roles.web]) {
      const meta = doc.spec.template.metadata;
      meta.annotations = {
        ...(meta.annotations ?? {}),
        [D08_LAUNCH_ANNOTATION]: handoff.launchId,
      };
    }
  }

  // Inverse the allowed delta and require the exact baseline graph.
  const inverse = clone(out);
  const inv = locate2(inverse, mode);
  if (mode === 'cold-zero') {
    inv.api.spec.replicas = baseline.find(isRole('game-api')).spec.replicas;
    inv.web.spec.replicas = baseline.find(isRole('game-web')).spec.replicas;
  } else {
    inv.api.spec.template.spec.containers[0].env.splice(-3, 3);
    inv.web.spec.template.spec.containers[0].env.splice(-1, 1);
    for (const doc of [inv.api, inv.web]) {
      delete doc.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION];
      if (Object.keys(doc.spec.template.metadata.annotations).length === 0)
        delete doc.spec.template.metadata.annotations;
    }
  }
  if (!same(inverse, baseline)) throw refuse();
  // Unchanged-neighbour proof: every other document is byte-identical.
  if (out.length !== baseline.length) throw refuse();
  return out;
}

const isRole = (name) => (d) =>
  d?.kind === 'Deployment' && d.metadata?.name === name;

function locate2(documents, mode) {
  const api = documents.find(isRole('game-api'));
  const web = documents.find(isRole('game-web'));
  if (!api || !web) throw refuse();
  void mode;
  return { api, web };
}
