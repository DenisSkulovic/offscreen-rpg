import {
  buildOpenRouterRouting,
  quoteMicrousd,
} from '@offscreen/models/execution';
import { toUsageRoute } from '../../../schemas/writer-route.rules.js';
import {
  type WriterRoute,
  type WriterRoutes,
} from '../../../schemas/writer-routes.schema.js';
import type { Mode } from '../../../story/story-play.types.js';
import type { WriterModel, WriterModels } from './writer-model.types.js';

export function requireWriterModel(
  models: WriterModels,
  mode: Mode,
): WriterModel {
  const model = models[mode];
  if (model === undefined) {
    throw new Error(`this Worker has no ${mode} route`);
  }
  return model;
}

/** A model for each mode that has both a route and an invoker (SP-202). */
export function toWriterModels(
  routes: WriterRoutes,
  invokers: Readonly<Partial<Record<Mode, WriterModel['invoker']>>>,
): WriterModels {
  const toModel = (mode: Mode) => {
    const route = routes[mode];
    const invoker = invokers[mode];
    return route && invoker && { [mode]: toWriterModel(route, invoker) };
  };
  return { ...toModel('live'), ...toModel('scripted') };
}

function toWriterModel(
  route: WriterRoute,
  invoker: WriterModel['invoker'],
): WriterModel {
  return {
    invoker,
    route: toReservationRoute(route),
    quote: quoteStep(route),
    maxOutputTokens: route.maxOutputTokensPerStep,
    prices: route.unitPrices,
  };
}

/** The route a reservation names: the derived Usage route and its execution host (SP-202). */
export function toReservationRoute(route: WriterRoute): WriterModel['route'] {
  const { usageRoute, host } = toUsageRoute(route);
  return { ...usageRoute, host };
}

/** What to reserve for one call: the route's input ceiling and output bound at its unit prices (MOD-39). */
function quoteStep(route: WriterRoute): WriterModel['quote'] {
  return quoteMicrousd(route.unitPrices, {
    ...(route.maxInputTokensPerStep !== undefined && {
      maxInputTokens: route.maxInputTokensPerStep,
    }),
    maxOutputTokens: route.maxOutputTokensPerStep,
  });
}

/** The provider routing a route's requests carry: only its provider; a live route caps its prices (MOD-40). */
export function providerRouting(
  found: WriterRoute,
  mode: Mode,
): Readonly<Record<string, unknown>> {
  return buildOpenRouterRouting(
    found.providerId,
    mode === 'live' ? found.unitPrices : undefined,
  );
}
