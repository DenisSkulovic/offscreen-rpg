import { createFalGenerator } from './fal.js';
import { fitPrompt } from './request.js';
import { createScriptedGenerator } from './scripted.js';
import type { ImageGenerator, ImageGeneratorConfig } from './types.js';

export type {
  ChargeEvidence,
  ImageGenerator,
  ImageGeneratorConfig,
  PreparedImageJob,
} from './types.js';

export { fitPrompt };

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
