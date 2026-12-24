import { reportUnhandledErrors } from './src/telemetry/unhandled-errors';

// Next runs this once per document, before the page is interactive, so an error raised while React
// takes over the server's page is reported too (WEB-51).
reportUnhandledErrors();
