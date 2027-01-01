// The Overview dashboard: whether data arrives, and the requests, browsers, attempts and work of the three programs.
import type { Page } from '../../builders/page.ts';
import { arrival } from './arrival.ts';
import { api } from './api.ts';
import { web } from './web.ts';
import { vitals } from './vitals.ts';
import { attempts } from './attempts.ts';
import { worker } from './worker.ts';

export const overview: Page = {
  name: 'overview',
  title: 'Offscreen | Overview',
  links: [
    { title: 'Runtime', url: '/d/offscreen-runtime' },
    { title: 'Telemetry', url: '/d/offscreen-telemetry' },
    { title: 'Explore', url: '/explore' },
  ],
  rows: [arrival, api, web, vitals, attempts, worker],
};
