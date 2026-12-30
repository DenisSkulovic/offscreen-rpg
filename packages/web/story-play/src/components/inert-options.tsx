import { TonedItem } from '@offscreen/design-system';
import type { Passage } from '@offscreen/story-play/schemas';
import { optionLook } from '../option-look';

/** The options a published passage offered, with their risk, as text: nothing here can be chosen (SPW-29). */
export function InertOptions({ options }: { options: Passage['options'] }) {
  if (options.length === 0) {
    return null;
  }
  const looks = options.map((option) => optionLook(option.style));
  const hasLook = looks.some(Boolean);
  return (
    <ul
      aria-label="Options offered then"
      // Safari announces a list without markers as no list, unless it is told.
      role={hasLook ? 'list' : undefined}
      className={hasLook ? 'list-none' : 'list-disc ps-6'}
    >
      {options.map((option, index) => {
        const look = looks[index];
        const words = option.risk
          ? `${option.label} (${option.risk})`
          : option.label;
        return (
          <li
            key={`${String(index)}:${option.label}`}
            dir="auto"
            className={look && 'my-1'}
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
