// A panel that shows figures as large numbers: the latest value of each query, with a small curve behind it.
import {
  BigValueColorMode,
  BigValueGraphMode,
  ReduceDataOptionsBuilder,
} from '@grafana/grafana-foundation-sdk/common';
import {
  FieldColorBuilder,
  FieldColorModeId,
  PanelBuilder,
  QueryGroupBuilder,
} from '@grafana/grafana-foundation-sdk/dashboardv2';
import { VisualizationV2Builder } from '@grafana/grafana-foundation-sdk/stat';
import type { Placed } from './page.ts';
import { type Query, targets } from './query.ts';

export interface Figure {
  readonly title: string;
  readonly description: string;
  /** One of Grafana's units, such as `s`, `reqps` or `percent`. */
  readonly unit: string;
  readonly queries: readonly Query[];
  readonly min?: number;
  readonly max?: number;
  /** The figure counts failures, so it is red. Every other figure is blue. */
  readonly failures?: true;
  /** Without the small curve, for a figure whose course says nothing. */
  readonly bare?: true;
}

export function figure(shown: Figure): Placed {
  const number = new VisualizationV2Builder()
    .unit(shown.unit)
    .graphMode(shown.bare ? BigValueGraphMode.None : BigValueGraphMode.Area)
    .colorMode(BigValueColorMode.Value)
    .reduceOptions(new ReduceDataOptionsBuilder().calcs(['lastNotNull']))
    .colorScheme(
      new FieldColorBuilder()
        .mode(FieldColorModeId.Fixed)
        .fixedColor(shown.failures ? 'red' : 'blue'),
    );
  if (shown.min !== undefined) {
    number.min(shown.min);
  }
  if (shown.max !== undefined) {
    number.max(shown.max);
  }
  return {
    panel: new PanelBuilder()
      .title(shown.title)
      .description(shown.description)
      .visualization(number)
      .data(new QueryGroupBuilder().targets(targets('metrics', shown.queries))),
    width: 6,
    height: 4,
  };
}
