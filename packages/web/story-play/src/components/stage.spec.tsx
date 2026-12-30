import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { baseOf, CAVE, looks, surroundings } from '../../test/fixtures/story';
import { Stage, type Look } from './stage';

const stage = (look: Look | undefined) => (
  <Stage look={look}>
    <p>The tide is out.</p>
  </Stage>
);

describe('Stage', () => {
  it('SPW-104 draws each value of a scene, so that one changed value looks different', () => {
    const changed = [
      {},
      { base: '#000001' },
      { second: '#000002' },
      { light: '#000003' },
      { direction: 'above' },
      { direction: 'left' },
      { direction: 'right' },
      { direction: 'around' },
      { spread: 'soft' },
      { haze: 'none' },
      { haze: 'dense' },
      { texture: 'smooth' },
      { texture: 'grainy' },
      { texture: 'organic' },
    ] as const;
    const drawn = changed.map((change) => {
      const page = render(
        stage({ scene: { ...CAVE, ...change }, reached: true }),
      );
      const html = surroundings()?.innerHTML;
      page.unmount();
      return html;
    });
    expect(new Set(drawn).size).toBe(changed.length);
    expect(drawn).not.toContain(undefined);
  });

  it('SPW-106 SPW-107 keeps the look it has while the reader has not come to another', () => {
    const page = render(stage({ scene: CAVE, reached: true }));
    page.rerender(stage({ scene: undefined, reached: false }));
    expect(looks().map(baseOf)).toEqual([CAVE.base]);
  });

  it('SPW-57 SPW-105 puts nothing of a scene around a neutral page, and the words apart from it', () => {
    const page = render(stage({ scene: undefined, reached: true }));
    expect(surroundings()).toBeNull();
    page.rerender(stage({ scene: CAVE, reached: true }));
    expect(surroundings()).not.toBeNull();
    expect(surroundings()).toHaveTextContent('');
    expect(page.getByText('The tide is out.').parentElement).toHaveClass(
      'bg-background',
    );
  });

  it('SPW-111 lets the most extreme scene neither widen the page nor take a press', () => {
    render(
      stage({
        scene: { ...CAVE, spread: 'soft', haze: 'dense', direction: 'around' },
        reached: true,
      }),
    );
    expect(surroundings()).toHaveClass('overflow-clip', 'pointer-events-none');
  });
});
