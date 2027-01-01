// Writes every dashboard's file into shared/, from where Grafana loads it:
//   pnpm --filter @offscreen/infra-dashboards generate
import { writeFile } from 'node:fs/promises';
import { DASHBOARDS, render } from './dashboards.ts';

for (const dashboard of DASHBOARDS) {
  await writeFile(
    new URL(`../shared/${dashboard.name}.json`, import.meta.url),
    await render(dashboard),
  );
}
