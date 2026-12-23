import type { ModelCallInput } from '@offscreen/model-execution';
import {
  quoteMicrousd,
  type StepInvocationService,
} from '@offscreen/models/execution';
import {
  usageRouteOf,
  type WriterRoute,
  type WriterRoutes,
} from '../schemas/writer-routes.js';
import type { Mode } from '../story-play.types.js';

/** The model that writes in one mode: how it is called, where its cost is booked and what it costs. */
export interface WriterModel {
  readonly invoker: Pick<StepInvocationService, 'prepareWire' | 'invoke'>;
  readonly route: ModelCallInput['route'];
  readonly quote: ModelCallInput['quote'];
  readonly prices: ModelCallInput['prices'];
}

/** The modes this Worker can write in. */
export type WriterModels = Readonly<Partial<Record<Mode, WriterModel>>>;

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
    prices: route.unitPrices,
  };
}

/** The route a reservation names: the derived Usage route and its execution host (SP-202). */
export function toReservationRoute(route: WriterRoute): WriterModel['route'] {
  const { usageRoute, host } = usageRouteOf(route);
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
