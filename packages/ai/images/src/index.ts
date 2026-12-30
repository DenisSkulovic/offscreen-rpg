import type {
  ImageGenerator,
  ImageGeneratorConfig,
} from './image-job/image-generator.types.js';
import { createImageGenerator as createGenerator } from './images.module.js';

export { checkImageSize, fitPrompt } from './image-job/request.rules.js';
export type {
  ChargeEvidence,
  ImageGenerator,
  ImageGeneratorConfig,
  PreparedImageJob,
} from './image-job/image-generator.types.js';

/** PIX-1, PIX-17: the one way a consumer gets a generator. */
export const createImageGenerator: (
  config: ImageGeneratorConfig,
) => ImageGenerator = createGenerator;
