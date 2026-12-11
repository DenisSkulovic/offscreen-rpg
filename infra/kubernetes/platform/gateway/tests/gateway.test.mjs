// Specification tests of the Gateway platform: platform/gateway/REQUIREMENTS.md (GW).
import assert from 'node:assert/strict';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const gateway = (values) =>
  ofRelease(render(environment, values), 'gateway').filter(
    (d) => d.kind === 'Gateway',
  );

test(
  'GW-1 one Gateway, named in values, for the hostname in values',
  NOT_BUILT('GW-1'),
  () => {
    const gateways = gateway({
      'gateway.name': 'spec-gateway',
      hostname: 'spec.example',
    });
    assert.equal(gateways.length, 1);
    assert.equal(gateways[0].metadata.name, 'spec-gateway');
    assert.ok(
      gateways[0].spec.listeners.every((l) => l.hostname === 'spec.example'),
    );
  },
);

test(
  'GW-2 HTTPS terminates TLS; HTTP only redirects',
  NOT_BUILT('GW-2'),
  () => {
    const docs = render(environment);
    const [g] = ofRelease(docs, 'gateway').filter((d) => d.kind === 'Gateway');
    const https = g.spec.listeners.find((l) => l.protocol === 'HTTPS');
    assert.equal(https.tls.mode, 'Terminate');
    const http = g.spec.listeners.find((l) => l.protocol === 'HTTP');
    const onHttp = docs.filter(
      (d) =>
        d.kind === 'HTTPRoute' &&
        d.spec.parentRefs.some((p) => p.sectionName === http.name),
    );
    assert.ok(onHttp.length > 0);
    for (const route of onHttp) {
      for (const rule of route.spec.rules) {
        assert.deepEqual(
          rule.filters.map((f) => f.type),
          ['RequestRedirect'],
        );
        assert.equal(rule.filters[0].requestRedirect.scheme, 'https');
        assert.ok(!rule.backendRefs?.length);
      }
    }
  },
);

test(
  'GW-3 cert-manager issues the certificate from the issuer in values',
  NOT_BUILT('GW-3'),
  () => {
    const docs = render(environment, { 'tls.issuer': 'spec-issuer' });
    assert.ok(
      ofRelease(docs, 'cert-manager').some((d) => d.kind === 'Deployment'),
    );
    const certificates = docs.filter((d) => d.kind === 'Certificate');
    assert.equal(certificates.length, 1);
    assert.equal(certificates[0].spec.issuerRef.name, 'spec-issuer');
    const none = render(environment, { 'certManager.provided': true });
    assert.ok(
      !ofRelease(none, 'cert-manager').some((d) => d.kind === 'Deployment'),
    );
  },
);

test('GW-4 only allowed namespaces attach routes', NOT_BUILT('GW-4'), () => {
  for (const l of gateway()[0].spec.listeners) {
    assert.notEqual(l.allowedRoutes?.namespaces?.from ?? 'Same', 'All', l.name);
  }
});

test(
  'GW-5 the dashboard and admin endpoints are not exposed',
  NOT_BUILT('GW-5'),
  () => {
    const docs = ofRelease(render(environment), 'gateway');
    assert.ok(
      !docs.some((d) => d.kind === 'IngressRoute' || d.kind === 'HTTPRoute'),
    );
    for (const s of docs.filter((d) => d.kind === 'Service')) {
      assert.ok(
        !s.spec.ports.some((p) => /dashboard|admin|traefik/.test(p.name ?? '')),
        s.metadata.name,
      );
    }
  },
);
