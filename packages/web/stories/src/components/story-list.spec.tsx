import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StoryList } from './story-list';

describe('StoryList', () => {
  it('STW-9 shows no titled list without stories', () => {
    const { container } = render(<StoryList title="Yours" stories={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
