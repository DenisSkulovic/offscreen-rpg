// A panel that lists log records, the newest first.
import { LogsSortOrder } from '@grafana/grafana-foundation-sdk/common';
import {
  PanelBuilder,
  QueryGroupBuilder,
} from '@grafana/grafana-foundation-sdk/dashboardv2';
import { VisualizationV2Builder } from '@grafana/grafana-foundation-sdk/logs';
import type { Placed } from './page.ts';
import { type Query, targets } from './query.ts';

/** The most records one query of a list returns. */
const LINES = 100;

export interface Records {
  readonly title: string;
  readonly description: string;
  readonly queries: readonly Query[];
  readonly width?: number;
  readonly height?: number;
}

export function records(list: Records): Placed {
  return {
    panel: new PanelBuilder()
      .title(list.title)
      .description(list.description)
      .visualization(
        new VisualizationV2Builder()
          .showTime(true)
          .sortOrder(LogsSortOrder.Descending)
          .enableLogDetails(true)
          .wrapLogMessage(true),
      )
      .data(
        new QueryGroupBuilder().targets(
          targets('logs', list.queries, { lines: LINES }),
        ),
      ),
    width: list.width ?? 24,
    height: list.height ?? 10,
  };
}
