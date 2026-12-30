// Writes the role's Workflow bundle into the file it is given, at the build of the image (WRK-91).
import { writeFile } from 'node:fs/promises';
import { attemptWorkflowsPath } from '@offscreen/story-play/worker';
import { failureConverterPath } from '@offscreen/temporal-payloads';
import { bundleWorkflowCode } from '@temporalio/worker';

const { code } = await bundleWorkflowCode({
  workflowsPath: attemptWorkflowsPath,
  failureConverterPath,
  // The SDK refuses a bundle without a source map in it; this one carries no source text.
  webpackConfigHook: (config) => ({
    ...config,
    devtool: 'inline-nosources-source-map',
  }),
});
await writeFile(process.argv[2] ?? '', code);
