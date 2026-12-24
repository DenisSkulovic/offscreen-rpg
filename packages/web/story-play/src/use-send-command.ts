'use client';
import { isOwnerRefusal } from '@offscreen/web-http';
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { type CommandBody, postCommand, type StorySnapshot } from './queries';
import { isStoryRefused } from './story-refusal';
import { storyKeys } from './story-keys';
import { readAbortSignal } from './abort-signal';
import {
  clearCommandRecord,
  readRawCommandRecord,
  saveCommandRecord,
} from './command-record';
import { resolvedBy } from './command-resolution';
import { isDefinitive, type NoticeCode, refusalNotice } from './refusals';

interface Target {
  client: QueryClient;
  storyId: string;
  ownerTag: string;
  /** Where this tab records the command. */
  key: string;
}

/** Awaited by every caller, so the controls stay disabled until the story is read again. */
const refresh = ({ client, ownerTag, storyId }: Target) =>
  client.invalidateQueries({ queryKey: storyKeys.story(ownerTag, storyId) });

/** What a failed request leaves: a refusal's notice, or an outcome that is not known. */
async function afterFailure(
  target: Target,
  command: CommandBody,
  error: unknown,
  scope: AbortSignal | undefined,
): Promise<NoticeCode | null> {
  const { client, ownerTag, storyId, key } = target;
  if (isDefinitive(error)) {
    clearCommandRecord(key);
    await refresh(target);
    return refusalNotice(error);
  }
  if (isOwnerRefusal(error)) {
    throw error;
  }
  // Unknown under a dead scope: the record stays for a later authorized check.
  if (scope?.aborted) {
    return null;
  }
  // The command may have committed: one story read, never a resend.
  await refresh(target).catch(() => undefined);
  const snapshot = client.getQueryData<StorySnapshot>(
    storyKeys.story(ownerTag, storyId),
  );
  if (resolvedBy(snapshot, { storyId, command })) {
    clearCommandRecord(key);
    return null;
  }
  return 'stillUnknown';
}

async function sendOnce(
  target: Target,
  command: CommandBody,
  scope: AbortSignal | undefined,
): Promise<NoticeCode | null> {
  const { client, ownerTag, storyId, key } = target;
  if (scope?.aborted) {
    return null;
  }
  if (isStoryRefused(client, ownerTag, storyId)) {
    return 'refused';
  }
  // Another screen of this tab may have sent a command meanwhile.
  if (readRawCommandRecord(key) !== null) {
    return null;
  }
  if (!saveCommandRecord(key, { storyId, command })) {
    return 'storageUnavailable';
  }
  try {
    await postCommand(ownerTag, storyId, command);
  } catch (error) {
    return afterFailure(target, command, error, scope);
  }
  clearCommandRecord(key);
  await refresh(target);
  return null;
}

export function useSendCommand({
  storyId,
  ownerTag,
  recordKey,
  onSettled,
}: {
  storyId: string;
  ownerTag: string;
  recordKey: string;
  onSettled: () => void;
}) {
  const client = useQueryClient();
  return useMutation({
    // Never paused and replayed later: no offline queue. `retry` alone does not stop that.
    networkMode: 'always',
    retry: false,
    mutationFn: (command: CommandBody, { meta }) =>
      sendOnce(
        { client, storyId, ownerTag, key: recordKey },
        command,
        // Aborted once the session scope is known to be over.
        readAbortSignal(meta?.scope),
      ),
    onSettled,
  });
}
