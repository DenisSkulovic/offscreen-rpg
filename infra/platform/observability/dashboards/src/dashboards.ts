// The dashboards that Grafana loads, and what each generated file holds (../REQUIREMENTS.md, GRF-27).
import { format } from 'prettier';
import { type Page, page } from './builders/page.ts';
import { home } from './dashboards/home.ts';
import { api } from './dashboards/api.ts';
import { dependencies } from './dashboards/dependencies/dependencies.ts';
import { storyteller } from './dashboards/storyteller/storyteller.ts';
import { runtime } from './dashboards/runtime.ts';
import { telemetry } from './dashboards/telemetry.ts';
import { web } from './dashboards/web.ts';
import { worker } from './dashboards/worker/worker.ts';

export const DASHBOARDS: readonly Page[] = [
  home,
  api,
  web,
  worker,
  storyteller,
  dependencies,
  runtime,
  telemetry,
];

/** The text of a dashboard's file, as it is committed. */
export const render = (dashboard: Page): Promise<string> =>
  format(JSON.stringify(page(dashboard)), { parser: 'json' });
