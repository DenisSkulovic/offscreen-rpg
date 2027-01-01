// The Core Web Vitals that real browsers report to Web, each a histogram by route template.

export interface Vital {
  readonly title: string;
  readonly histogram: string;
  /** Grafana's unit. */
  readonly unit: string;
  /** What counts as good (WEB-56). */
  readonly good: string;
}

export const VITALS: readonly Vital[] = [
  {
    title: 'Largest contentful paint',
    histogram: 'offscreen_web_vitals_largest_contentful_paint_seconds',
    unit: 's',
    good: 'at most 2.5 s',
  },
  {
    title: 'Interaction to next paint',
    histogram: 'offscreen_web_vitals_interaction_to_next_paint_seconds',
    unit: 's',
    good: 'at most 200 ms',
  },
  {
    title: 'Cumulative layout shift',
    histogram: 'offscreen_web_vitals_cumulative_layout_shift',
    unit: 'none',
    good: 'at most 0.1',
  },
];

/** The value that three of four page views stayed under, in total or for each value of the labels in `by`. */
export const p75 = (of: Vital, labels: string, by = ''): string =>
  `histogram_quantile(0.75, sum by (le${by && `, ${by}`}) (rate(${of.histogram}_bucket{service_name="game-web",${labels}}[$__rate_interval]))) >= 0`;
