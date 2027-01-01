// The dashboards that Grafana loads, and what each generated file holds (../REQUIREMENTS.md, GRF-27).
import { format } from 'prettier';
import type { Resource } from './builders/page.ts';
import { overview } from './dashboards/overview.ts';
import { runtime } from './dashboards/runtime.ts';
import { telemetry } from './dashboards/telemetry.ts';

/** One dashboard: the name of its file, and what builds it. */
export interface Source {
  readonly name: string;
  readonly build: () => Resource;
}

export const DASHBOARDS: readonly Source[] = [
  { name: 'overview', build: overview },
  { name: 'runtime', build: runtime },
  { name: 'telemetry', build: telemetry },
];

/** The text of a dashboard's file, as it is committed. */
export const render = ({ build }: Source): Promise<string> =>
  format(JSON.stringify(build()), { parser: 'json' });
