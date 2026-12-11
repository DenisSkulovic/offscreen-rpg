import { describe, it } from 'vitest';

// Diagnostics and display settings, observable only on a running server. Each moves to the
// built-server suite (test/server) when it is built: telemetry in WEB-CONF-02, WEB-50 after AN-54.
describe('built server', () => {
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
    'WEB-47 no diagnostic carries a URL, path or query value, header, cookie, identifier, message or stack',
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
