import { describe, it } from 'vitest';

// Browser diagnostics and display settings, observable only on a running server. Each moves to
// the built-server suite (test/server) when it is built: browser reports in WEB-CONF-03, WEB-50
// after AN-54.
describe('built server', () => {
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
});
