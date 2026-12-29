import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { promptState } from '../../test/fixtures/prompt';
import { StoryPrompt } from './story-prompt';

const areaRef = { current: null };

describe('StoryPrompt', () => {
  it('SPW-89 shows nothing where no prompt was read and none is typed', () => {
    const { container } = render(
      <StoryPrompt prompt={promptState()} stage="writable" areaRef={areaRef} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('SPW-89 a prompt that could not be read says so and can be read again', () => {
    render(
      <StoryPrompt
        prompt={promptState({ isReadFailed: true })}
        stage="writable"
        areaRef={areaRef}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The Story Prompt could not be loaded.',
    );
    expect(screen.getByRole('button')).toBeEnabled();
  });
});
