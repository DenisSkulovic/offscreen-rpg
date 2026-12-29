import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  documentAnswer,
  documentRange,
  documentSummary,
  id,
  OWNER_TAG,
  refusal,
} from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { DocumentText } from './document-text';

const BREAKS = 'text that breaks the viewer';
vi.mock(import('@offscreen/document-viewer'), async (original) => {
  const viewer = await original();
  return {
    ...viewer,
    DocumentViewer: (props) => {
      if (props.body === BREAKS) {
        throw new Error('a defect of the viewer');
      }
      return viewer.DocumentViewer(props);
    },
  };
});

const show = () =>
  renderScoped(
    <DocumentText
      ownerTag={OWNER_TAG}
      collection={{ collectionId: id(11), edition: 1 }}
      document={documentSummary(1)}
    />,
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DocumentText', () => {
  it('STW-131 a text that cannot be shown says so in its place', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('reportError', vi.fn());
    server.use(documentAnswer(() => documentRange(BREAKS)));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This document cannot be shown.',
    );
  });

  it('STW-50 a failed further part keeps what was read, and tries again', async () => {
    let isDown = true;
    server.use(
      documentAnswer((start) => {
        if (start === 0) {
          return documentRange('First ', 0, 6);
        }
        if (isDown) {
          isDown = false;
          return refusal(400, 'invalid_request');
        }
        return documentRange('second.', 6);
      }),
    );
    show();
    const more = await screen.findByRole('button', {
      name: 'More of this document',
    });
    await userEvent.click(more);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The rest of the document could not be loaded.',
    );
    expect(screen.getByText('First')).toBeVisible();
    await userEvent.click(more);
    expect(await screen.findByText('First second.')).toBeVisible();
  });
});
