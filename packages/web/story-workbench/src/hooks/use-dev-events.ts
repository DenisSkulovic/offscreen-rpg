'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { type DevConnection, DevStream } from '../dev-stream';
import type { Preview } from '../frames';

const streamSupported = () => typeof EventSource !== 'undefined';

/** The development stream of one story, for the open panels. */
export function useDevEvents({
  storyId,
  ownerTag,
}: {
  storyId: string;
  ownerTag: string;
}): {
  connection: DevConnection;
  preview: Preview | undefined;
  previewUnavailable: boolean;
} {
  const client = useQueryClient();
  const [connection, setConnection] = useState<DevConnection>(() =>
    streamSupported() ? 'connecting' : 'unavailable',
  );
  const [preview, setPreview] = useState<Preview>();
  const [previewUnavailable, setPreviewUnavailable] = useState(false);

  useEffect(() => {
    if (!streamSupported()) {
      return;
    }
    const stream = new DevStream(
      client,
      { storyId, ownerTag },
      { setConnection, setPreview, setPreviewUnavailable },
    );
    return () => {
      stream.close();
    };
  }, [client, ownerTag, storyId]);

  return { connection, preview, previewUnavailable };
}
