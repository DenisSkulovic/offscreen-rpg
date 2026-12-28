import { createImageGenerator, type ImageGenerator } from '@offscreen/images';

/** SP-309: development offers a scripted generator for the scripted mode; live illustrations are disabled. */
export function createIllustrationGenerators(
  deployment: 'development' | 'release',
): { readonly scripted?: ImageGenerator } {
  return deployment === 'development'
    ? {
        scripted: createImageGenerator({
          kind: 'scripted',
          model: 'scripted/image',
          unitPriceMicrousd: 40_000,
          script: {
            submit: 'accept',
            delayMs: 500,
            result: 'success',
            image: 'valid',
            costUsd: '0.03',
          },
        }),
      }
    : {};
}
