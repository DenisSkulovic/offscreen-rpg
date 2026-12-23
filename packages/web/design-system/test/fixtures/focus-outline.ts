/** The classes of the keyboard-focus outline a focused control draws itself (DS-22). */
export const focusOutline = [
  'focus-visible:outline-solid',
  'focus-visible:outline-2',
  'focus-visible:outline-ring',
  'focus-visible:outline-offset-2',
];

/** The classes a composite's wrapper carries to draw the outline for the inner control in `slot` (DS-22). */
export const wrapperOutline = (slot: string) =>
  ['outline-solid', 'outline-2', 'outline-ring', 'outline-offset-2'].map(
    (utility) => `has-[[data-slot=${slot}]:focus-visible]:${utility}`,
  );
