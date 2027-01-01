// A row of the Overview dashboard. What real browsers measured on the pages of Web.
import { curve } from '../../builders/curve.ts';
import type { Row } from '../../builders/page.ts';

export const vitals: Row = {
  title: 'Web | browser Core Web Vitals, p75 of real-user reports',
  panels: [
    curve({
      title: 'Largest contentful paint p75 by route',
      description:
        "From browsers' reports to Web; delivery is best-effort and a closed tab may send nothing. Good is at most 2.5 s (WEB-56). No data is unknown, not zero.",
      unit: 's',
      width: 8,
      queries: [
        {
          expr: 'histogram_quantile(0.75, sum by (le, http_route) (rate(offscreen_web_vitals_largest_contentful_paint_seconds_bucket{service_name="game-web"}[$__rate_interval])))',
          legend: '{{http_route}}',
        },
      ],
    }),
    curve({
      title: 'Interaction to next paint p75 by route',
      description:
        "From browsers' reports to Web; delivery is best-effort and a closed tab may send nothing. Good is at most 200 ms (WEB-56). No data is unknown, not zero.",
      unit: 's',
      width: 8,
      queries: [
        {
          expr: 'histogram_quantile(0.75, sum by (le, http_route) (rate(offscreen_web_vitals_interaction_to_next_paint_seconds_bucket{service_name="game-web"}[$__rate_interval])))',
          legend: '{{http_route}}',
        },
      ],
    }),
    curve({
      title: 'Cumulative layout shift p75 by route',
      description:
        "From browsers' reports to Web; delivery is best-effort and a closed tab may send nothing. Good is at most 0.1 (WEB-56). No data is unknown, not zero.",
      unit: 'none',
      width: 8,
      queries: [
        {
          expr: 'histogram_quantile(0.75, sum by (le, http_route) (rate(offscreen_web_vitals_cumulative_layout_shift_bucket{service_name="game-web"}[$__rate_interval])))',
          legend: '{{http_route}}',
        },
      ],
    }),
  ],
};
