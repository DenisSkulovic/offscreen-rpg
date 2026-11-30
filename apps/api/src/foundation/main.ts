/**
 * Guarded actual entry for the private developer API foundation
 * (compiled to dist/src/foundation/main.js). Starts only when executed as the
 * main module; importing it performs no startup.
 */
import { pathToFileURL } from 'node:url';
import { productionDeps, runFoundation } from './lifecycle.js';

export { runFoundation, productionDeps };

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  void runFoundation(productionDeps());
}
