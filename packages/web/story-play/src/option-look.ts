import type { Passage } from '@offscreen/story-play/schemas';

type Style = Passage['options'][number]['style'];

/**
 * An option's style in the words of the design system, which calls the symbol a sign. Nothing for
 * a style that shows nothing, so that such an option is as one without a style (SPW-114).
 */
export function optionLook(style: Style) {
  if (!style) {
    return undefined;
  }
  const { tone, glow, symbol } = style;
  if (tone === 'plain' && !glow && symbol === 'none') {
    return undefined;
  }
  return { tone, glow, sign: symbol === 'none' ? undefined : symbol };
}
