'use client';

import { isOwnerRefusal } from '@offscreen/web-http';
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type CommandBody,
  postCommand,
  storyRefusalOptions,
  storyViewOptions,
} from '../queries';
import {
  clearCommandRecord,
  commandRecordKey,
  readRawCommandRecord,
  saveCommandRecord,
} from '../command-record';
import { positionOf, resolvedBy } from '../command-resolution';
import { isDefinitive, type NoticeCode, refusalNotice } from '../refusals';

/** `again`: the recorded command, sent once more because the participant asked (SPW-59). */
type SentCommand = CommandBody & { again?: true };

interface Target {
  client: QueryClient;
  storyId: string;
  ownerTag: string;
}

const keyOf = ({ ownerTag, storyId }: Target) =>
  commandRecordKey(ownerTag, storyId);

/** The story as this session last read it. */
const readSnapshot = ({ client, ownerTag, storyId }: Target) =>
  client.getQueryData(storyViewOptions(ownerTag, storyId).queryKey);

/** Awaited by every caller, so the controls stay disabled until the story is read again. */
const refresh = ({ client, ownerTag, storyId }: Target) =>
  client.invalidateQueries({
    queryKey: storyViewOptions(ownerTag, storyId).queryKey,
  });

/** What a failed request leaves: a refusal's notice, or an outcome that is not known. */
async function afterFailure(
  target: Target,
  command: SentCommand,
  error: unknown,
  scope: AbortSignal | undefined,
): Promise<NoticeCode | null> {
  const key = keyOf(target);
  if (isDefinitive(error, command.again)) {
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
  // The command may have committed: one story read, never a resend by itself.
  await refresh(target).catch(() => undefined);
  if (resolvedBy(readSnapshot(target), { storyId: target.storyId, command })) {
    clearCommandRecord(key);
    return null;
  }
  return 'stillUnknown';
}

async function sendOnce(
  target: Target,
  command: SentCommand,
  scope: AbortSignal | undefined,
): Promise<NoticeCode | null> {
  const { client, ownerTag, storyId } = target;
  const key = keyOf(target);
  if (scope?.aborted) {
    return null;
  }
  if (client.getQueryData(storyRefusalOptions(ownerTag, storyId).queryKey)) {
    // Of one sent before, nobody can say that nothing was started.
    return command.again ? 'stillUnknown' : 'refused';
  }
  // One sent again is already the record.
  if (!command.again) {
    // Another screen of this tab may have sent a command meanwhile.
    if (readRawCommandRecord(key) !== null) {
      return null;
    }
    if (!saveCommandRecord(key, { storyId, command })) {
      return 'storageUnavailable';
    }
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

/** Sends one command, or the recorded one again, at once or not at all; its result is the notice it leaves, if any, and where the story stood then. */
export function useSendCommand({
  storyId,
  ownerTag,
  onSettled,
}: {
  storyId: string;
  ownerTag: string;
  onSettled: () => void;
}) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (command: SentCommand, { meta }) => {
      const target = { client, storyId, ownerTag };
      // The scope is aborted once the session is known to be over.
      const notice = await sendOnce(target, command, meta?.scope);
      return { notice, position: positionOf(readSnapshot(target)) };
    },
    onSettled,
  });
}
