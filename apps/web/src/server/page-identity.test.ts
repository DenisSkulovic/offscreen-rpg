import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';

const app = path.resolve(__dirname, '../../app');
const pages = ['(authenticated)', '(control)'].flatMap((group) =>
  readdirSync(path.join(app, group), { recursive: true, encoding: 'utf8' })
    .filter((file) => path.basename(file) === 'page.tsx')
    .map((file) => path.join(group, file)),
);

// The layout is not re-rendered on soft navigation; only the page's own check sees a new session.
it.each(pages)('WEB-14 %s confirms its session identity', (file) => {
  expect(readFileSync(path.join(app, file), 'utf8')).toContain(
    '<PageIdentity ownerTag={ownerTag}>',
  );
});
