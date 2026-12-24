import type { Option } from '@offscreen/story-play/schemas';

/** The options a published passage offered, with their risk, as text: nothing here can be chosen (SPW-28, SPW-39). */
export function InertOptions({
  options,
}: Readonly<{ options: readonly Option[] }>) {
  if (options.length === 0) {
    return null;
  }
  return (
    <ul aria-label="Options offered then" className="list-disc pl-6">
      {options.map((option, index) => (
        <li key={`${String(index)}:${option.label}`}>
          {option.risk ? `${option.label} (${option.risk})` : option.label}
        </li>
      ))}
    </ul>
  );
}
