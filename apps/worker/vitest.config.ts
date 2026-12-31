import server from '@offscreen/config/vitest/server';
import { mergeConfig } from 'vitest/config';

// Its integration cases start real Workers. More files at once only make each start slower, until a
// case passes its time limit on a runner of four cores; the whole run is no shorter.
export default mergeConfig(server, { test: { maxWorkers: 2 } });
