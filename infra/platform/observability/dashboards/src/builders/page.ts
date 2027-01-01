// A dashboard: what every one has alike, and the place of each panel in its rows.
import {
  AnnotationQueryBuilder,
  type Dashboard,
  DashboardBuilder,
  DashboardLinkBuilder,
  DashboardLinkType,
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

/** The prefix of every `uid`, and the tag of every dashboard. */
const PRODUCT = 'offscreen';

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
export interface Variable {
  readonly name: string;
  readonly label: string;
  readonly values: string;
}

export interface Page {
  /** The name of the file, and with the prefix in front the `uid`. */
  readonly name: string;
  readonly title: string;
  /** The start page, the page of one service, or the page of a cause. */
  readonly level: 'start' | 'service' | 'cause';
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

/** What every process sends while it runs. */
const REPORT = 'nodejs_eventloop_utilization_ratio';

/** The mark of each start of a process: it reports now and did not report one step of the query before. */
const starts = (): AnnotationQueryBuilder =>
  new AnnotationQueryBuilder()
    .name('Process starts')
    .enable(true)
    .hide(false)
    .iconColor('blue')
    .query({
      build: () => ({
        kind: 'DataQuery',
        group: 'prometheus',
        version: 'v0',
        datasource: { name: DATA_SOURCE.metrics },
        // The step grows with the time range, so a fixed minute would miss most starts of a week.
        spec: { expr: `${REPORT} unless ${REPORT} offset $__interval` },
      }),
    })
    .legacyOptions({
      titleFormat: '{{service_name}} started',
      textFormat: 'process {{instance}}',
      step: '60s',
    });

/** The levels whose dashboards a dashboard lists at its top: its own and those below. Home is alone on its level. */
const LISTED = {
  start: ['service', 'cause'],
  service: ['service', 'cause'],
  cause: ['cause'],
} as const;

/** Where Grafana shows the dashboard of this name. */
export const address = (name: string): string => `/d/${PRODUCT}-${name}`;

/** The links at the top of every dashboard: to Home, and to the dashboards of each level from its own down. */
const links = (level: Page['level']): DashboardLinkBuilder[] => [
  new DashboardLinkBuilder()
    .title('Home')
    .url(address('home'))
    .keepTime(true)
    .includeVars(true),
  ...LISTED[level].map((listed) =>
    new DashboardLinkBuilder()
      .title(listed)
      .type(DashboardLinkType.Dashboards)
      .tags([PRODUCT, listed])
      .asDropdown(true)
      .keepTime(true)
      .includeVars(true),
  ),
];

const variable = ({ name, label, values }: Variable): QueryVariableBuilder =>
  new QueryVariableBuilder(name)
    .label(label)
    .query(labelValues(values))
    .definition(values)
    .refresh(VariableRefresh.OnDashboardLoad)
    .multi(true)
    .includeAll(true)
    .current({ text: 'All', value: '$__all' })
    .allValue('.*');

export function page(source: Page): Resource {
  const dashboard = new DashboardBuilder(source.title)
    .tags([PRODUCT, source.level])
    .editable(false)
    .timeSettings(
      new TimeSettingsBuilder().from('now-1h').to('now').autoRefresh('30s'),
    )
    .annotations([starts()])
    .links(links(source.level))
    .variables((source.variables ?? []).map(variable));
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
    metadata: { name: `${PRODUCT}-${source.name}` },
    spec: dashboard.layout(new RowsBuilder().rows(rows)).build(),
  };
}
