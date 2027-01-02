import server from '@offscreen/config/vitest/server';
import { defineConfig, mergeConfig } from 'vitest/config';

// One file at a time: a file that plays cases runs a Temporal server and up to four trials, so two
// side by side take the processor from each other and pass the time limit of a file.
export default mergeConfig(
  server,
  defineConfig({ test: { fileParallelism: false } }),
);
