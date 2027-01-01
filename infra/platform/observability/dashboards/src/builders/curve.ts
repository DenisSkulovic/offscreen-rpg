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

export function curve(curve: Curve): Placed {
  const drawing = new VisualizationV2Builder()
    .unit(curve.unit)
    .spanNulls(false)
    .legend(
      new VizLegendOptionsBuilder()
        .showLegend(true)
        .displayMode(LegendDisplayMode.List)
        .placement(LegendPlacement.Bottom),
    );
  if (curve.min !== undefined) {
    drawing.min(curve.min);
  }
  if (curve.max !== undefined) {
    drawing.max(curve.max);
  }
  if (curve.decimals !== undefined) {
    drawing.decimals(curve.decimals);
  }
  if (curve.draw === 'bars') {
    drawing.drawStyle(GraphDrawStyle.Bars).fillOpacity(60);
  }
  if (curve.draw === 'points') {
    drawing.showPoints(VisibilityMode.Always);
  }
  const data = new QueryGroupBuilder().targets(
    targets(curve.store ?? 'metrics', curve.queries),
  );
  if (curve.interval !== undefined) {
    data.queryOptions(new QueryOptionsSpecBuilder().interval(curve.interval));
  }
  return {
    panel: new PanelBuilder()
      .title(curve.title)
      .description(curve.description)
      .visualization(drawing)
      .data(data),
    width: curve.width ?? 12,
    height: curve.height ?? 8,
  };
}
