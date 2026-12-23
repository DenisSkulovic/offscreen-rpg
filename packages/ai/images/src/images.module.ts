import { FalAcquisitionService } from './fal/fal-acquisition.service.js';
import { FalImageGeneratorService } from './fal/fal-image-generator.service.js';
import { requireFalConfig } from './fal/fal-job.rules.js';
import { FalMediaClient } from './fal/fal-media.client.js';
import { FalQueueClient } from './fal/fal-queue.client.js';
import { SingleSendClient } from './fal/single-send.client.js';
import type {
  FalGeneratorConfig,
  ImageGenerator,
  ImageGeneratorConfig,
  ScriptedGeneratorConfig,
} from './image-job/image-generator.types.js';
import { checkModelAndPrice } from './image-job/request.rules.js';
import { SendPermitService } from './image-job/send-permit.service.js';
import { ScriptedImageGeneratorService } from './scripted/scripted-image-generator.service.js';

function createFalGenerator(config: FalGeneratorConfig): ImageGenerator {
  requireFalConfig(config);
  const { model, credentials, unitPriceMicrousd } = config;
  const transport = new SingleSendClient(config.fetch ?? globalThis.fetch);
  return new FalImageGeneratorService(
    new FalQueueClient(transport, { model, credentials }),
    new SendPermitService(),
    new FalAcquisitionService(new FalMediaClient(transport, credentials)),
    { model, unitPriceMicrousd },
  );
}

function createScriptedGenerator(
  config: ScriptedGeneratorConfig,
): ImageGenerator {
  checkModelAndPrice(config.model, config.unitPriceMicrousd);
  return new ScriptedImageGeneratorService(
    config,
    config.clock ?? Date.now,
    new SendPermitService(),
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
