import type { ViteUserConfig } from 'vitest/config';

declare const server: ViteUserConfig;
// eslint-disable-next-line import-x/no-default-export -- the type of the configuration beside it
export default server;
