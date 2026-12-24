import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EvidenceText } from './evidence-text';

describe('EvidenceText', () => {
  it('SWB-14 shows the text literally, in its own direction', () => {
    const hostile = '<img src=x onerror=alert(1)>';
    render(<EvidenceText text={hostile} content="present" />);
    expect(screen.getByText(hostile)).toHaveAttribute('dir', 'auto');
    expect(document.querySelector('img')).toBeNull();
  });

  it.each(['erased', 'corrupt'] as const)(
    'SWB-12 names text that is %s instead of showing it empty',
    (content) => {
      render(<EvidenceText text="" content={content} />);
      expect(screen.getByText(content)).toBeVisible();
    },
  );
});
