import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook/nextjs-vite';

const storybookDir = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(storybookDir, '..');

const config: StorybookConfig = {
  stories: ['../src/features/**/*.stories.@(ts|tsx)'],
  addons: ['@storybook/addon-a11y'],
  framework: {
    name: '@storybook/nextjs-vite',
    options: {},
  },
  staticDirs: ['../public'],
  async viteFinal(viteConfig) {
    viteConfig.resolve ??= {};
    viteConfig.resolve.alias = {
      ...viteConfig.resolve.alias,
      '@': webRoot,
      'server-only': path.resolve(webRoot, 'src/test/server-only-stub.ts'),
    };
    return viteConfig;
  },
};

export default config;