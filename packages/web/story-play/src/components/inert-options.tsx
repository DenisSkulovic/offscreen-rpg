import { TonedItem } from '@offscreen/design-system';
import type { Passage } from '@offscreen/story-play/schemas';
import { optionLook } from '../option-look';

/** The options a published passage offered, with their risk, as text: nothing here can be chosen (SPW-29). */
export function InertOptions({ options }: { options: Passage['options'] }) {
  if (options.length === 0) {
    return null;
  }
  return (
    <ul aria-label="Options offered then" className="list-disc ps-6">
      {options.map((option, index) => {
        const look = optionLook(option.style);
        const words = option.risk
          ? `${option.label} (${option.risk})`
          : option.label;
        return (
          <li
            key={`${String(index)}:${option.label}`}
            dir="auto"
            className={look && 'my-1 list-none'}
          >
            {look ? (
              <TonedItem {...look} className="text-base">
                {words}
              </TonedItem>
            ) : (
              words
            )}
          </li>
        );
      })}
    </ul>
  );
}
