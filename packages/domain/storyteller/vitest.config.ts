import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import server from '@offscreen/config/vitest/server';
import { mergeConfig } from 'vitest/config';

// Drizzle ships an ESM and a CommonJS copy. The built packages load the CommonJS one; the sources
// under test must too, as they do in production, or its error classes are two different classes.
const drizzle = dirname(createRequire(__filename).resolve('drizzle-orm'));

export default mergeConfig(server, {
  resolve: {
    alias: [
      {
        find: /^drizzle-orm(\/.*)?$/,
        replacement: `${drizzle}$1/index.cjs`,
      },
    ],
  },
});
