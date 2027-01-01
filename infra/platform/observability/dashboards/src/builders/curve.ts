// A panel that draws figures over time. A gap in the data stays a gap: nothing is joined over it.
import {
  GraphDrawStyle,
  GraphThresholdsStyleConfigBuilder,
  GraphThresholdsStyleMode,
  LegendDisplayMode,
  LegendPlacement,
  VisibilityMode,
  VizLegendOptionsBuilder,
} from '@grafana/grafana-foundation-sdk/common';
import {
  DataLinkBuilder,
  FieldColorBuilder,
  FieldColorModeId,
  PanelBuilder,
  QueryGroupBuilder,
  QueryOptionsSpecBuilder,
  ThresholdsConfigBuilder,
  ThresholdsMode,
} from '@grafana/grafana-foundation-sdk/dashboardv2';
import { VisualizationV2Builder } from '@grafana/grafana-foundation-sdk/timeseries';
import type { Placed } from './page.ts';
import { type Query, type Store, targets, tracesOf } from './query.ts';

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
  /** The `service_name` of the service whose traces a link of the panel opens, for the same time range. */
  readonly traces?: string;
  /** The curve counts failures, so it is red. No other curve is. */
  readonly failures?: true;
  /** More than three series: the legend is a table with the last and the highest value, sorted. */
  readonly many?: true;
  /** The limit that a requirement names, drawn as a line. */
  readonly limit?: number;
  /** Bars for counts of an interval, points for values that are rare; otherwise lines. */
  readonly draw?: 'bars' | 'points';
  /** The shortest interval a query is asked for, where the data is sparser than the panel is wide. */
  readonly interval?: string;
}

/** How the curve is drawn: its unit, range, colour and style. */
function drawingOf(drawn: Curve): VisualizationV2Builder {
  const drawing = new VisualizationV2Builder()
    .unit(drawn.unit)
    .spanNulls(false)
    .legend(
      drawn.many
        ? new VizLegendOptionsBuilder()
            .showLegend(true)
            .displayMode(LegendDisplayMode.Table)
            .placement(LegendPlacement.Bottom)
            .calcs(['lastNotNull', 'max'])
            .sortBy('Last *')
            .sortDesc(true)
        : new VizLegendOptionsBuilder()
            .showLegend(true)
            .displayMode(LegendDisplayMode.List)
            .placement(LegendPlacement.Bottom),
    );
  if (drawn.failures) {
    drawing.colorScheme(
      new FieldColorBuilder().mode(FieldColorModeId.Fixed).fixedColor('red'),
    );
  }
  if (drawn.limit !== undefined) {
    drawing
      .thresholds(
        new ThresholdsConfigBuilder().mode(ThresholdsMode.Absolute).steps([
          { value: null, color: 'transparent' },
          { value: drawn.limit, color: 'orange' },
        ]),
      )
      .thresholdsStyle(
        new GraphThresholdsStyleConfigBuilder().mode(
          GraphThresholdsStyleMode.Line,
        ),
      );
  }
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
  return drawing;
}

export function curve(drawn: Curve): Placed {
  const data = new QueryGroupBuilder().targets(
    targets(drawn.store ?? 'metrics', drawn.queries),
  );
  if (drawn.interval !== undefined) {
    data.queryOptions(new QueryOptionsSpecBuilder().interval(drawn.interval));
  }
  const panel = new PanelBuilder()
    .title(drawn.title)
    .description(drawn.description)
    .visualization(drawingOf(drawn))
    .data(data);
  if (drawn.traces !== undefined) {
    panel.links([
      new DataLinkBuilder()
        .title(`Traces of ${drawn.traces} in this time range`)
        .url(tracesOf(drawn.traces)),
    ]);
  }
  return {
    panel,
    width: drawn.width ?? 12,
    height: drawn.height ?? 8,
  };
}
