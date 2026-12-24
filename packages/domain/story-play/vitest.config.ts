import server from '@offscreen/config/vitest/server';
import { mergeConfig } from 'vitest/config';

// Five integration files start a Temporal server and bundle the Workflows. With a file for every
// core they starve each other and cases run out of time.
export default mergeConfig(server, { test: { maxWorkers: 4 } });
