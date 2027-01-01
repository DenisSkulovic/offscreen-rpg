// A panel that lists the alerts that fire now. The SDK has no builder for Grafana's alert list, so its
// options are written here as Grafana's interface saves them.
import { PanelBuilder } from '@grafana/grafana-foundation-sdk/dashboardv2';
import type { Placed } from './page.ts';

/** Grafana's number for "the most important first". */
const BY_IMPORTANCE = 3;

/** The most alerts the list shows. */
const ALERTS = 20;

export interface Alerts {
  readonly title: string;
  readonly description: string;
}

export function alerts(list: Alerts): Placed {
  return {
    panel: new PanelBuilder()
      .title(list.title)
      .description(list.description)
      .visualization({
        build: () => ({
          kind: 'VizConfig',
          group: 'alertlist',
          version: '',
          spec: {
            options: {
              viewMode: 'list',
              groupMode: 'default',
              groupBy: [],
              maxItems: ALERTS,
              sortOrder: BY_IMPORTANCE,
              dashboardAlerts: false,
              alertName: '',
              alertInstanceLabelFilter: '',
              stateFilter: {
                firing: true,
                pending: false,
                noData: false,
                normal: false,
                error: false,
              },
            },
            fieldConfig: { defaults: {}, overrides: [] },
          },
        }),
      }),
    width: 24,
    height: 6,
  };
}
