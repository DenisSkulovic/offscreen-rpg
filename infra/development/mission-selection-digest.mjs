// Read-only mission selection digests for local live spending permission preparation.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const storyPlay = join(
  root,
  'packages/domain/story-play/dist/src/execution/index.js',
);
const quotes = join(root, 'packages/domain/story-play/dist/src/commands/quotes.js');
const {
  writerRouteConfigurationSchema,
  writerAdmissionPolicy,
} = await import(pathToFileURL(storyPlay).href);
const { selectionDigest, commandSelectionDigest } = await import(
  pathToFileURL(quotes).href
);

const [mode, ...rest] = process.argv.slice(2);
if (!mode) {
  console.error(
    'usage: mission-selection-digest.mjs <begin|diagnostic|continuation> ...',
  );
  process.exit(1);
}

if (mode === 'begin') {
  const [path] = rest;
  if (!path) {
    console.error(
      'usage: mission-selection-digest.mjs begin <launch-selection.json>',
    );
    process.exit(1);
  }
  const selection = JSON.parse(readFileSync(path, 'utf8'));
  console.log(selectionDigest(selection));
} else if (mode === 'diagnostic' || mode === 'continuation') {
  const [storyId, path] = rest;
  if (!storyId || !path) {
    console.error(
      `usage: mission-selection-digest.mjs ${mode} <story-id> <command.json>`,
    );
    process.exit(1);
  }
  const command = JSON.parse(readFileSync(path, 'utf8'));
  console.log(commandSelectionDigest(storyId, command));
} else {
  console.error('unknown mode; expected begin, diagnostic or continuation');
  process.exit(1);
}

// Validate local route can still be derived when `.env.play.route.json` exists.
const routePath = join(root, '.env.play.route.json');
try {
  const route = JSON.parse(readFileSync(routePath, 'utf8'));
  writerAdmissionPolicy(writerRouteConfigurationSchema.parse(route));
} catch {
  // optional; digest output does not depend on route presence
}