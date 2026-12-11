// @vitest-environment node
import { describe, it } from 'vitest';

// Statements verified only in a real browser. The Storybook story tests that
// prove them run in CI once the browser suite is built (DS-REQ-01 conformance).
describe('browser-verified statements (not built: no browser suite yet)', () => {
  it.todo(
    'DS-8 root attributes rendered in the server HTML change the computed tokens',
  );
  it.todo('DS-9 every primitive scales with the root font size');
  it.todo(
    'DS-16 portalled overlays take the root theme, not the opener area appearance',
  );
  it.todo('DS-17 nested overlays stack above their parent and page content');
  it.todo(
    'DS-20 each interactive family passes its APG keyboard interaction in a real browser',
  );
  it.todo(
    'DS-22 the keyboard focus outline is painted in ring and reaches 3:1',
  );
  it.todo('DS-23 every pointer target meets SC 2.5.8');
  it.todo(
    'DS-24 each interactive family shows its states, in both schemes, by more than color',
  );
  it.todo(
    'DS-29 tooltip appears on hover and focus, stays while hovered, closes on Escape',
  );
  it.todo(
    'DS-35 no primitive clips or hides content at 320 px, 200 % text and text spacing',
  );
  it.todo('DS-36 every story renders in both schemes');
  it.todo(
    'DS-37 every story has no axe violation of WCAG 2.2 A and AA rules in both schemes',
  );
  it.todo('DS-40 preferences outrank story appearance and consumer styling');
});
