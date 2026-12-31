/**
 * Every route Web serves, as the template telemetry may name (WEB-40, WEB-47). Not a routing
 * table: Next routes by the app directory, and a test checks that each of its routes is here.
 */
const ROUTES = [
  '/',
  '/sign-in',
  '/restore-account',
  '/account',
  '/account/billing',
  '/home',
  '/stories',
  '/stories/new',
  '/stories/starts/[clientKey]',
  '/stories/[storyId]',
  '/stories/[storyId]/archive',
  '/stories/[storyId]/history',
  '/stories/[storyId]/history/[sequence]',
  '/dev/stories/[storyId]',
  '/control',
  '/control/[userId]',
  '/healthz/live',
  '/healthz/ready',
  '/browser-reports',
] as const;

const TEMPLATES = ROUTES.map((route) => ({
  route,
  segments: route.split('/').filter(Boolean),
}));

const KNOWN: ReadonlySet<string> = new Set(ROUTES);

/** Whether `template` is the template of one of Web's routes. */
export const isRoute = (template: string) => KNOWN.has(template);

const isDynamic = (segment: string) => segment.startsWith('[');

/**
 * The template of the route that serves `pathname`, preferring a static segment over a
 * dynamic one from the left, as Next does; `undefined` when no route does.
 */
export function findRouteTemplate(pathname: string): string | undefined {
  const segments = pathname.split('/').filter(Boolean);
  let best: { route: string; rank: string } | undefined;
  for (const template of TEMPLATES) {
    if (
      template.segments.length !== segments.length ||
      !template.segments.every(
        (part, index) => isDynamic(part) || part === segments[index],
      )
    ) {
      continue;
    }
    const rank = template.segments
      .map((part) => (isDynamic(part) ? 1 : 0))
      .join('');
    if (!best || rank < best.rank) {
      best = { route: template.route, rank };
    }
  }
  return best?.route;
}
