// Specification tests of the Gateway platform: platform/gateway/REQUIREMENTS.md (GW).
import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
  CERTIFICATE,
  DEPLOYMENT,
  GATEWAY,
  HTTP_ROUTE,
  SERVICE,
} from '../../../tests/objects.ts';
import { ofKind, ofRelease, render } from '../../../tests/render.ts';

function gatewayOf(values = {}) {
  const [gateway, ...others] = ofKind(
    ofRelease(render(values), 'gateway'),
    GATEWAY,
  );
  assert.ok(gateway && others.length === 0);
  return gateway;
}

/** The settings of the Gateway API implementation, which are the arguments of its program. */
function settingsOfTraefik() {
  const [traefik, ...others] = ofKind(
    ofRelease(render(), 'traefik'),
    DEPLOYMENT,
  );
  assert.ok(traefik && others.length === 0);
  const args = traefik.spec.template.spec.containers.flatMap(
    (container) => container.args,
  );
  assert.ok(args.includes('--ping=true'), 'the settings are arguments');
  return args;
}

test('GW-1 one Gateway, named in values, for the hostname in values', () => {
  const { metadata, spec } = gatewayOf({
    'gateway.name': 'spec-gateway',
    hostname: 'spec.example',
  });
  assert.equal(metadata.name, 'spec-gateway');
  for (const { name, hostname } of spec.listeners) {
    assert.equal(hostname, 'spec.example', name);
  }
});

test('GW-2 HTTPS terminates TLS; HTTP only redirects', () => {
  const { listeners } = gatewayOf().spec;
  const listener = (protocol: string) =>
    listeners.find((candidate) => candidate.protocol === protocol);
  assert.equal(listener('HTTPS')?.tls?.mode, 'Terminate');
  const http = listener('HTTP');
  assert.ok(http);
  const rules = ofKind(render(), HTTP_ROUTE)
    .filter(({ spec }) =>
      spec.parentRefs.some((parent) => parent.sectionName === http.name),
    )
    .flatMap(({ spec }) => spec.rules);
  assert.ok(rules.length > 0);
  for (const { filters, backendRefs } of rules) {
    assert.deepEqual(filters, [
      { type: 'RequestRedirect', requestRedirect: { scheme: 'https' } },
    ]);
    assert.deepEqual(backendRefs, []);
  }
});

test('GW-3 cert-manager issues the certificate from the issuer in values', () => {
  const certificates = ofKind(
    ofRelease(render({ 'tls.issuer': 'spec-issuer' }), 'gateway'),
    CERTIFICATE,
  ).filter(({ spec }) => !spec.isCA);
  assert.deepEqual(
    certificates.map(({ spec }) => spec.issuerRef.name),
    ['spec-issuer'],
  );
});

test.each([
  ['false', true],
  ['true', false],
])(
  'GW-8 cert-manager is installed unless the cluster provides it: provided %s',
  (provided, installed) => {
    const objects = render({ 'certManager.provided': provided });
    const deployments = ofKind(ofRelease(objects, 'cert-manager'), DEPLOYMENT);
    assert.equal(deployments.length > 0, installed);
  },
);

test('GW-4 only allowed namespaces attach routes', () => {
  for (const { name, allowedRoutes } of gatewayOf().spec.listeners) {
    assert.notEqual(allowedRoutes?.namespaces.from, 'All', name);
  }
});

test('GW-5 the dashboard and admin endpoints are not exposed', () => {
  const objects = ofRelease(render(), 'traefik');
  const services = ofKind(objects, SERVICE);
  assert.ok(services.length > 0);
  assert.ok(
    !objects.some(({ kind }) => ['IngressRoute', 'HTTPRoute'].includes(kind)),
  );
  for (const { metadata, spec } of services) {
    const ports = spec.ports.map((port) => port.name ?? '').join(' ');
    assert.doesNotMatch(ports, /dashboard|admin|traefik/, metadata.name);
  }
});

test.fails.each(['NodePort', 'LoadBalancer'])(
  'GW-9 the applications are told the address of the client, not that of a node: %s',
  (type) => {
    const services = ofKind(
      ofRelease(render({ 'gateway.service.type': type }), 'traefik'),
      SERVICE,
    );
    assert.ok(services.length > 0);
    for (const { metadata, spec } of services) {
      assert.equal(spec.externalTrafficPolicy, 'Local', metadata.name);
    }
  },
);

test('GW-9 an address that a request names is not believed', () => {
  // Traefik drops the header of a sender that it was not told to trust.
  assert.doesNotMatch(
    settingsOfTraefik().join('\n'),
    /forwardedheaders|proxyprotocol/i,
  );
});

test('GW-10 the Gateway writes no record of single requests', () => {
  const args = settingsOfTraefik();
  // Traefik keeps an access log only when told to; its own log is kept above DEBUG.
  assert.doesNotMatch(args.join('\n'), /accesslog|log\.level=(debug|trace)/i);
});

test.fails('GW-7 answers over HTTPS carry Strict-Transport-Security', () => {
  // As a header of a route, or as the Gateway implementation's own setting for it.
  const setting = /Strict-Transport-Security|stsSeconds/i;
  // The definitions of the kinds only describe such a setting.
  const objects = render()
    .filter(({ kind }) => kind !== 'CustomResourceDefinition')
    .map((object) => JSON.stringify(object));
  assert.ok(objects.length > 0);
  assert.ok(objects.some((object) => setting.test(object)));
});
