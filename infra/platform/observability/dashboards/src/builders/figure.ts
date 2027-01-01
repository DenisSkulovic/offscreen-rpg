// A panel that shows figures as large numbers: what each query answers now. A series that is no longer
// reported has no value now, so the number disappears with it.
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
import { type Placed, address } from './page.ts';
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
  /** The name of the dashboard that a click on the number opens, for the same time range. */
  readonly opens?: string;
}

export function figure(shown: Figure): Placed {
  const number = new VisualizationV2Builder()
    .unit(shown.unit)
    .graphMode(BigValueGraphMode.None)
    .colorMode(BigValueColorMode.Value)
    .reduceOptions(new ReduceDataOptionsBuilder().calcs(['lastNotNull']))
    .colorScheme(
      new FieldColorBuilder()
        .mode(FieldColorModeId.Fixed)
        .fixedColor(shown.failures ? 'red' : 'blue'),
    );
  if (shown.opens !== undefined) {
    number.dataLinks([
      {
        title: `Open ${shown.opens}`,
        url: `${address(shown.opens)}?\${__url_time_range}`,
      },
    ]);
  }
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
      .data(
        new QueryGroupBuilder().targets(
          targets('metrics', shown.queries, { now: true }),
        ),
      ),
    width: 6,
    height: 4,
  };
}
