import type { WriterRoute, WriterRoutes } from './writer-routes.schema.js';

/** The one derivation from a route to its Usage route and its execution host (SP-202). */
export function usageRouteOf(route: WriterRoute): {
  readonly usageRoute: {
    readonly source: 'llm';
    readonly provider: string;
    readonly item: string;
  };
  readonly host: string;
} {
  return {
    usageRoute: {
      source: 'llm',
      provider: route.supplier,
      item: route.modelId,
    },
    host: route.providerId,
  };
}

/** Start-up check: each configured mode's route supplier equals the supplier its transport bills through (SP-203). */
export function checkTransportSuppliers(
  routes: WriterRoutes,
  transports: Partial<
    Record<'live' | 'scripted', { readonly supplier: string }>
  >,
): void {
  for (const mode of ['live', 'scripted'] as const) {
    const route = routes[mode];
    if (route !== undefined && route.supplier !== transports[mode]?.supplier) {
      throw new Error(
        `the ${mode} route names supplier ${route.supplier}, which its transport does not bill through`,
      );
    }
  }
}
