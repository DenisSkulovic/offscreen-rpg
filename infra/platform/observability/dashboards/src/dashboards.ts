// The dashboards that Grafana loads, and what each generated file holds (../REQUIREMENTS.md, GRF-27).
import { format } from 'prettier';

/** One dashboard: the name of its file, and what builds it. */
export interface Source {
  readonly name: string;
  readonly build: () => { readonly metadata: { readonly name: string } };
}

export const DASHBOARDS: readonly Source[] = [];

/** The text of a dashboard's file, as it is committed. */
export const render = ({ build }: Source): Promise<string> =>
  format(JSON.stringify(build()), { parser: 'json' });
