import { FalImageClient } from './fal/fal-image.client.js';
import { requireFalConfig } from './fal/fal-job.rules.js';
import { SingleSendClient } from './fal/single-send.client.js';
import { ImageGeneratorService } from './image-job/image-generator.service.js';
import type {
  FalGeneratorConfig,
  ImageGenerator,
  ImageGeneratorConfig,
  ScriptedGeneratorConfig,
} from './image-job/image-generator.types.js';
import { checkModelAndPrice } from './image-job/request.rules.js';
import { ScriptedImageClient } from './scripted/scripted-image.client.js';

function createFalGenerator(config: FalGeneratorConfig): ImageGenerator {
  requireFalConfig(config);
  const { model, credentials, unitPriceMicrousd } = config;
  const transport = new SingleSendClient(config.fetch ?? globalThis.fetch);
  return new ImageGeneratorService(
    new FalImageClient(transport, { model, credentials }),
    { supplier: 'fal', model, unitPriceMicrousd },
  );
}

function createScriptedGenerator(
  config: ScriptedGeneratorConfig,
): ImageGenerator {
  checkModelAndPrice(config.model, config.unitPriceMicrousd);
  const { model, unitPriceMicrousd } = config;
  return new ImageGeneratorService(
    new ScriptedImageClient(config.script, config.clock ?? Date.now),
    { supplier: 'scripted', model, unitPriceMicrousd },
  );
}

/** PIX-1: a live fal generator or a scripted one; any other kind throws before any I/O. */
export function createImageGenerator(
  config: ImageGeneratorConfig,
): ImageGenerator {
  switch (config.kind) {
    case 'fal':
      return createFalGenerator(config);
    case 'scripted':
      return createScriptedGenerator(config);
    default:
      throw new TypeError('image generator kind is unknown');
  }
}
