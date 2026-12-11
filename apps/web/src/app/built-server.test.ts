import { describe, it } from 'vitest';

// These statements are observable only on the built standalone server, answering real HTTP
// requests against a stub API. The conformance issue adds that suite and moves each case there.
describe('built server', () => {
  it.todo('WEB-3 an unknown path answers 404 with the not-found page');
  it.todo(
    'WEB-7 an invalid or missing setting stops the server before it listens, naming the setting only',
  );
  it.todo(
    'WEB-25 every page carries a nonce-based Content Security Policy that its own scripts satisfy',
  );
  it.todo('WEB-35 readiness turns 503 when shutdown begins');
  it.todo(
    'WEB-37 SIGTERM: not ready, serves through the propagation delay, then drains admitted requests and exits',
  );
  it.todo(
    'WEB-38 an unhandled rejection writes one record without message or stack and exits nonzero',
  );
  it.todo(
    'WEB-40 each page and route-handler request records one duration with method, route template, status and outcome',
  );
  it.todo(
    'WEB-41 each request is one trace with a span per API call, and the call carries the trace context',
  );
  it.todo(
    'WEB-42 each failed request writes one record with route template, status or abort, error class, reference and trace id',
  );
  it.todo('WEB-43 the reference on the error page finds its failure record');
  it.todo(
    'WEB-46 every response carrying private content forbids storage by any cache',
  );
  it.todo(
    'WEB-47 no diagnostic carries a URL, path or query value, header, cookie, identifier, message or stack',
  );
  it.todo(
    'WEB-49 shutdown ends within its deadline, abandoning late requests with a nonzero exit',
  );
  it.todo(
    'WEB-50 the first HTML of every page carries the signed-in person display settings as root settings',
  );
  it.todo(
    'WEB-51 each page reports its Core Web Vitals and unhandled errors with only route template, value or class and reference',
  );
  it.todo(
    'WEB-52 the report endpoint refuses anything but a schema-exact JSON report within the size limit, recording nothing',
  );
  it.todo(
    'WEB-53 reports beyond the per-process rate limit answer 429 and record nothing',
  );
  it.todo(
    'WEB-54 an accepted report becomes one metric observation or one error record by route template',
  );
  it.todo(
    'WEB-55 the development forwarding drops browser trace-context headers before the API',
  );
});
