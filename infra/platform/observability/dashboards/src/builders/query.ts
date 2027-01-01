// The queries of a panel, each against one of the group's two stores that panels draw from.
import { TargetBuilder } from '@grafana/grafana-foundation-sdk/dashboardv2';
import * as loki from '@grafana/grafana-foundation-sdk/loki';
import * as prometheus from '@grafana/grafana-foundation-sdk/prometheus';

/** Prometheus or Loki, by the fixed `uid` of its data source. */
export type Store = 'metrics' | 'logs';

export const DATA_SOURCE = {
  metrics: 'offscreen-metrics',
  logs: 'offscreen-logs',
} as const satisfies Record<Store, string>;

export interface Query {
  readonly expr: string;
  /** The name of each series in the legend; left out, Grafana names it by its labels. */
  readonly legend?: string;
}

/** The letters by which Grafana names the queries of a panel. */
export const REF_IDS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The queries as Grafana runs them; `lines` bounds a list of log records, `now` asks for the one value of the end of the time range, `table` for those values as lines of a table. */
export function targets(
  store: Store,
  queries: readonly Query[],
  {
    lines,
    now,
    table,
  }: {
    readonly lines?: number;
    readonly now?: true;
    readonly table?: true;
  } = {},
): TargetBuilder[] {
  return queries.map(({ expr, legend }, index) => {
    const query =
      store === 'metrics'
        ? new prometheus.QueryV2Builder()
        : new loki.QueryV2Builder().queryType('range');
    query.datasource({ name: DATA_SOURCE[store] }).expr(expr);
    if ((now ?? table) && query instanceof prometheus.QueryV2Builder) {
      query.instant(true).range(false);
      if (table) {
        query.format(prometheus.PromQueryFormat.Table);
      }
    }
    if (legend !== undefined) {
      query.legendFormat(legend);
    }
    if (lines !== undefined && query instanceof loki.QueryV2Builder) {
      query.maxLines(lines);
    }
    return new TargetBuilder().refId(REF_IDS.charAt(index)).query(query);
  });
}
