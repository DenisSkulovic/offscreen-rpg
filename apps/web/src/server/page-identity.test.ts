import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../app/(authenticated)');
const pages = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
  (file) => path.basename(file) === 'page.tsx',
);

// The layout is not re-rendered on soft navigation; only the page's own check sees a new session.
it.each(pages)('%s confirms its session identity', (file) => {
  expect(readFileSync(path.join(root, file), 'utf8')).toContain(
    '<PageIdentity ownerTag={ownerTag}>',
  );
});
