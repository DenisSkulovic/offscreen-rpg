import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_TAG,
  OTHER_ACCOUNT_TAG,
  TYPED_KEY,
} from '../../test/fixtures/api';
import { TypedTextGuard } from './typed-text-guard';

const entry = JSON.stringify({ writer: ACCOUNT_TAG, premise: 'Only A.' });
const kept = () => window.sessionStorage.getItem(TYPED_KEY);

describe('TypedTextGuard', () => {
  it('STW-101 leaves the text of its own account', () => {
    window.sessionStorage.setItem(TYPED_KEY, entry);
    render(<TypedTextGuard accountTag={ACCOUNT_TAG} />);
    expect(kept()).toBe(entry);
  });

  it('STW-101 removes what another account wrote, and shows nothing', () => {
    window.sessionStorage.setItem(TYPED_KEY, entry);
    const { container } = render(
      <TypedTextGuard accountTag={OTHER_ACCOUNT_TAG} />,
    );
    expect(kept()).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });
});
