import {
  resolutionOperationReceiptSchema,
  type ResolutionOperationReceipt,
} from '@offscreen/story-interface/stories';
import { webFetch } from './web-transport';
import { assertCurrentOwner, type OwnerCapture } from './web-owner';

export type ResolutionReceiptRead =
  | { kind: 'ok'; receipt: ResolutionOperationReceipt }
  | { kind: 'not_found' }
  | { kind: 'unauthorized' }
  | { kind: 'transient'; status: number };

export async function readResolutionReceipt(
  capture: OwnerCapture,
  storyId: string,
  operationId: string,
  signal?: AbortSignal,
): Promise<ResolutionReceiptRead> {
  const response = await webFetch(
    capture,
    `/stories/${storyId}/resolutions/${operationId}/receipt`,
    signal === undefined ? {} : { signal },
  );
  if (response.status === 404) {
    return { kind: 'not_found' };
  }
  if (response.status === 401) {
    return { kind: 'unauthorized' };
  }
  if (!response.ok) {
    return { kind: 'transient', status: response.status };
  }
  const receipt = resolutionOperationReceiptSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return { kind: 'ok', receipt };
}
