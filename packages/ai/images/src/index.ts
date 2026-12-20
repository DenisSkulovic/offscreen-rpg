import { createFalGenerator } from './fal.js';
import { createScriptedGenerator } from './scripted.js';
import type { ImageGenerator, ImageGeneratorConfig } from './types.js';

export type {
  AcquireOutcome,
  ChargeEvidence,
  ImageGenerator,
  ImageGeneratorConfig,
  PreparedImageJob,
  ResultOutcome,
  ScriptedImageScript,
  StatusOutcome,
  SubmitOutcome,
} from './types.js';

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
