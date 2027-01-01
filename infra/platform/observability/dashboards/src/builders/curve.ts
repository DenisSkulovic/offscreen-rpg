// A panel that draws figures over time. A gap in the data stays a gap: nothing is joined over it.
import {
  GraphDrawStyle,
  LegendDisplayMode,
  LegendPlacement,
  VisibilityMode,
  VizLegendOptionsBuilder,
} from '@grafana/grafana-foundation-sdk/common';
import {
  PanelBuilder,
  QueryGroupBuilder,
  QueryOptionsSpecBuilder,
} from '@grafana/grafana-foundation-sdk/dashboardv2';
import { VisualizationV2Builder } from '@grafana/grafana-foundation-sdk/timeseries';
import type { Placed } from './page.ts';
import { type Query, type Store, targets } from './query.ts';

export interface Curve {
  readonly title: string;
  readonly description: string;
  /** One of Grafana's units, such as `s`, `reqps` or `percentunit`. */
  readonly unit: string;
  readonly queries: readonly Query[];
  readonly store?: Store;
  readonly width?: number;
  readonly height?: number;
  readonly min?: number;
  readonly max?: number;
  readonly decimals?: number;
  /** Bars for counts of an interval, points for values that are rare; otherwise lines. */
  readonly draw?: 'bars' | 'points';
  /** The shortest interval a query is asked for, where the data is sparser than the panel is wide. */
  readonly interval?: string;
}

export function curve(drawn: Curve): Placed {
  const drawing = new VisualizationV2Builder()
    .unit(drawn.unit)
    .spanNulls(false)
    .legend(
      new VizLegendOptionsBuilder()
        .showLegend(true)
        .displayMode(LegendDisplayMode.List)
        .placement(LegendPlacement.Bottom),
    );
  if (drawn.min !== undefined) {
    drawing.min(drawn.min);
  }
  if (drawn.max !== undefined) {
    drawing.max(drawn.max);
  }
  if (drawn.decimals !== undefined) {
    drawing.decimals(drawn.decimals);
  }
  if (drawn.draw === 'bars') {
    drawing.drawStyle(GraphDrawStyle.Bars).fillOpacity(60);
  }
  if (drawn.draw === 'points') {
    drawing.showPoints(VisibilityMode.Always);
  }
  const data = new QueryGroupBuilder().targets(
    targets(drawn.store ?? 'metrics', drawn.queries),
  );
  if (drawn.interval !== undefined) {
    data.queryOptions(new QueryOptionsSpecBuilder().interval(drawn.interval));
  }
  return {
    panel: new PanelBuilder()
      .title(drawn.title)
      .description(drawn.description)
      .visualization(drawing)
      .data(data),
    width: drawn.width ?? 12,
    height: drawn.height ?? 8,
  };
}
