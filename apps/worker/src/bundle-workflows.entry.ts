// Writes the role's Workflow bundle into the file it is given, at the build of the image (WRK-91).
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { failureConverterPath } from '@offscreen/temporal-payloads';
import { bundleWorkflowCode } from '@temporalio/worker';

// Found, not imported: `@offscreen/story-play/worker` would load every Activity to name one file.
const workflowsPath = fileURLToPath(
  import.meta.resolve('@offscreen/story-play/workflows'),
);
const { code } = await bundleWorkflowCode({
  workflowsPath,
  failureConverterPath,
  // The SDK refuses a bundle without a source map in it; this one carries no source text.
  webpackConfigHook: (config) => ({
    ...config,
    devtool: 'inline-nosources-source-map',
  }),
});
await writeFile(process.argv[2] ?? '', code);
