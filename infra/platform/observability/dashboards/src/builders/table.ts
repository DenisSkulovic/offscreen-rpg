// A panel that shows a table: one line for each set of labels, one column for each query, each one value
// for the chosen time range. For what has more values than a curve can show.
import {
  PanelBuilder,
  QueryGroupBuilder,
  TransformationBuilder,
} from '@grafana/grafana-foundation-sdk/dashboardv2';
import { VisualizationV2Builder } from '@grafana/grafana-foundation-sdk/table';
import type { Placed } from './page.ts';
import { REF_IDS, targets } from './query.ts';

export interface Column {
  readonly name: string;
  /** One of Grafana's units. */
  readonly unit: string;
  readonly expr: string;
  /** The column counts failures, so its figures are red. */
  readonly failures?: true;
}

/** What makes the figures of a column red. */
const RED = [
  { id: 'color', value: { mode: 'fixed', fixedColor: 'red' } },
  { id: 'custom.cellOptions', value: { type: 'color-text' } },
];

export interface Table {
  readonly title: string;
  readonly description: string;
  readonly columns: readonly Column[];
  readonly height?: number;
}

export function table(shown: Table): Placed {
  const lines = new VisualizationV2Builder().filterable(true);
  const names: Record<string, string> = {};
  shown.columns.forEach(({ name, unit, failures }, index) => {
    // Grafana names the value of each query after its letter.
    names[`Value #${REF_IDS.charAt(index)}`] = name;
    lines.overrideByName(name, [
      { id: 'unit', value: unit },
      ...(failures ? RED : []),
    ]);
  });
  return {
    panel: new PanelBuilder()
      .title(shown.title)
      .description(shown.description)
      .visualization(lines)
      .data(
        new QueryGroupBuilder()
          .targets(targets('metrics', shown.columns, { table: true }))
          .transformations([
            new TransformationBuilder().group('merge').options({}),
            new TransformationBuilder().group('organize').options({
              excludeByName: { Time: true },
              renameByName: names,
            }),
          ]),
      ),
    width: 24,
    height: shown.height ?? 10,
  };
}
