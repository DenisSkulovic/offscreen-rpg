import type { ViteUserConfig } from 'vitest/config';

declare const server: ViteUserConfig;
/**
 * The Vitest configuration of a server workspace (CFG-18 to CFG-20).
 * @public Every server workspace's `vitest.config.ts` exports it.
 */
// eslint-disable-next-line import-x/no-default-export -- the type of the configuration beside it
export default server;
