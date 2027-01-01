// A dashboard: what every one has alike, and the place of each panel in its rows.
import {
  type Dashboard,
  DashboardBuilder,
  DashboardLinkBuilder,
  type DataQueryKind,
  GridBuilder,
  GridItemBuilder,
  type PanelBuilder,
  QueryVariableBuilder,
  RowBuilder,
  RowsBuilder,
  TimeSettingsBuilder,
  VariableRefresh,
} from '@grafana/grafana-foundation-sdk/dashboardv2';
import { DATA_SOURCE } from './query.ts';

/** The columns of Grafana's grid. */
const COLUMNS = 24;

/** A panel with its size in the grid: columns wide, rows high. */
export interface Placed {
  readonly panel: PanelBuilder;
  readonly width: number;
  readonly height: number;
}

export interface Row {
  /** Left out, the row has no heading. */
  readonly title?: string;
  readonly panels: readonly Placed[];
}

/** A choice at the top of a dashboard, filled with the values of a label in Prometheus. */
interface Variable {
  readonly name: string;
  readonly label: string;
  readonly values: string;
}

export interface Page {
  /** The name of the file, and with `offscreen-` in front the `uid`. */
  readonly name: string;
  readonly title: string;
  readonly links: readonly { readonly title: string; readonly url: string }[];
  readonly variables?: readonly Variable[];
  readonly rows: readonly Row[];
}

/** The file Grafana loads: a dashboard as a resource of its API. */
export interface Resource {
  readonly apiVersion: 'dashboard.grafana.app/v2';
  readonly kind: 'Dashboard';
  readonly metadata: { readonly name: string };
  readonly spec: Dashboard;
}

/** The key under which Grafana takes a variable's query as one string. */
const AS_STRING = '__legacyStringValue';

const labelValues = (values: string): { build: () => DataQueryKind } => ({
  build: () => ({
    kind: 'DataQuery',
    group: 'prometheus',
    version: 'v0',
    datasource: { name: DATA_SOURCE.metrics },
    spec: { [AS_STRING]: values },
  }),
});

export function page(source: Page): Resource {
  const dashboard = new DashboardBuilder(source.title)
    .tags(['offscreen'])
    .editable(false)
    .timeSettings(
      new TimeSettingsBuilder().from('now-1h').to('now').autoRefresh('30s'),
    )
    .links(
      source.links.map(({ title, url }) =>
        new DashboardLinkBuilder().title(title).url(url),
      ),
    )
    .variables(
      (source.variables ?? []).map(({ name, label, values }) =>
        new QueryVariableBuilder(name)
          .label(label)
          .query(labelValues(values))
          .definition(values)
          .refresh(VariableRefresh.OnDashboardLoad)
          .multi(true)
          .includeAll(true)
          .current({ text: 'All', value: '$__all' })
          .allValue('.*'),
      ),
    );
  let id = 0;
  const rows = source.rows.map(({ title, panels }) => {
    const grid = new GridBuilder();
    let x = 0;
    let y = 0;
    let tallest = 0;
    for (const { panel, width, height } of panels) {
      if (x + width > COLUMNS) {
        x = 0;
        y += tallest;
        tallest = 0;
      }
      id += 1;
      const key = `panel-${String(id)}`;
      dashboard.element(key, panel.id(id));
      grid.item(
        new GridItemBuilder().name(key).x(x).y(y).width(width).height(height),
      );
      x += width;
      tallest = Math.max(tallest, height);
    }
    const row = new RowBuilder().layout(grid);
    return title === undefined ? row.hideHeader(true) : row.title(title);
  });
  return {
    apiVersion: 'dashboard.grafana.app/v2',
    kind: 'Dashboard',
    metadata: { name: `offscreen-${source.name}` },
    spec: dashboard.layout(new RowsBuilder().rows(rows)).build(),
  };
}
