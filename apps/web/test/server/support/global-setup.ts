import { cpSync, existsSync } from 'node:fs';
import { STANDALONE, WEB } from './web-server';
import path from 'node:path';

/** The standalone output needs the static assets beside it, as the image copies them. */
export default function globalSetup(): void {
  if (!existsSync(path.join(STANDALONE, 'server.js'))) {
    throw new Error(
      'No standalone build: run `pnpm test:integration --filter=@offscreen/web`',
    );
  }
  cpSync(
    path.join(WEB, '.next/static'),
    path.join(STANDALONE, '.next/static'),
    {
      recursive: true,
    },
  );
  cpSync(path.join(WEB, 'public'), path.join(STANDALONE, 'public'), {
    recursive: true,
  });
}
