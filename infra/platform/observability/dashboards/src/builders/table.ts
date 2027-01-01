// A panel that shows a table: one line for each set of labels, one column for each query, as they are
// now. For what has more values than a curve can show.
import {
  PanelBuilder,
  QueryGroupBuilder,
  TransformationBuilder,
} from '@grafana/grafana-foundation-sdk/dashboardv2';
import { VisualizationV2Builder } from '@grafana/grafana-foundation-sdk/table';
import type { Placed } from './page.ts';
import { REF_IDS, targets } from './query.ts';

interface Column {
  readonly name: string;
  /** One of Grafana's units. */
  readonly unit: string;
  readonly expr: string;
}

export interface Table {
  readonly title: string;
  readonly description: string;
  readonly columns: readonly Column[];
  readonly height?: number;
}

export function table(shown: Table): Placed {
  const lines = new VisualizationV2Builder().filterable(true);
  const names: Record<string, string> = {};
  shown.columns.forEach(({ name, unit }, index) => {
    // Grafana names the value of each query after its letter.
    names[`Value #${REF_IDS.charAt(index)}`] = name;
    lines.overrideByName(name, [{ id: 'unit', value: unit }]);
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
