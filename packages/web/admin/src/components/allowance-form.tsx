'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import {
  setAllowanceSchema,
  type AccountUsage,
} from '@offscreen/admin/schemas';
import {
  Button,
  Checkbox,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
} from '@offscreen/design-system';
import { formatUsd, usdToMicrousd } from '../money';
import {
  accountUsageOptions,
  notSavedReason,
  sendAllowance,
  type AllowanceCommand,
} from '../queries';
import { TRANSPORT_LABEL, type ReadableAccountUsage } from './usage-view';

/** A Usage read that resolved exactly one account, with or without a lane. */
type ResolvedAccountUsage = Extract<
  AccountUsage,
  { status: 'account' | 'accountWithoutLane' }
>;

export type AllowanceFormProps = {
  ownerTag: string;
  targetUserId: string;
  /** The latest figures for this form's one account. Only a selected lane gets an editor. */
  usage: ResolvedAccountUsage;
  /** False while a read is running or has failed: no new change may start then. */
  figuresAreCurrent: boolean;
};

/** Sends one command and reads the figures again once nothing is in doubt. */
function useAllowanceSave(ownerTag: string, targetUserId: string) {
  const queryClient = useQueryClient();
  const readAgain = () =>
    queryClient.invalidateQueries({
      queryKey: accountUsageOptions(ownerTag, targetUserId).queryKey,
    });
  // `variables` is the one frozen command; a retry sends it unchanged.
  return useMutation({
    mutationFn: (command: AllowanceCommand) =>
      sendAllowance(ownerTag, targetUserId, command),
    // Never queued while offline and sent later by itself.
    networkMode: 'always',
    retry: false,
    onSuccess: readAgain,
    onError: (error) => (notSavedReason(error) ? readAgain() : undefined),
  });
}

type AllowanceSave = ReturnType<typeof useAllowanceSave>;

/**
 * The one change in flight and its outcome for one account. The caller keys it by that
 * account, so another account, or none, discards it. It lives above the editor, so a refresh
 * that shows another lane of the same account, or none, keeps an unconfirmed change and its retry.
 */
export function AllowanceForm({
  ownerTag,
  targetUserId,
  usage,
  figuresAreCurrent,
}: AllowanceFormProps) {
  const save = useAllowanceSave(ownerTag, targetUserId);
  const refusal = save.isError ? notSavedReason(save.error) : undefined;
  const unconfirmed = save.isError && !refusal;
  const locked = save.isPending || unconfirmed;

  useEffect(() => {
    if (!locked) {
      return;
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [locked]);

  return (
    <div className="space-y-3">
      {usage.status === 'account' && (
        // A different lane starts an empty draft: nothing typed for one lane carries over.
        <AllowanceDraft
          key={usage.laneId}
          usage={usage}
          locked={locked}
          pending={save.isPending}
          canStart={figuresAreCurrent && !locked}
          onSubmit={(command) => save.mutate(command)}
        />
      )}
      <AllowanceOutcome save={save} refusal={refusal} />
    </div>
  );
}

/** What became of the frozen command, named by the lane it was sent to. */
function AllowanceOutcome({
  save,
  refusal,
}: {
  save: AllowanceSave;
  refusal: string | undefined;
}) {
  const sentTo = `the ${save.variables?.transport} lane`;
  if (save.isSuccess) {
    return (
      <p role="status">
        {save.data.status === 'applied' ? 'Saved' : 'Already saved'} to {sentTo}{' '}
        as policy revision {save.data.resultRevision}.
      </p>
    );
  }
  if (!save.isError) {
    return null;
  }
  if (refusal) {
    return (
      <p role="alert">
        Not saved to {sentTo}: {refusal}
      </p>
    );
  }
  return (
    <div role="alert" className="space-y-2">
      <p>
        Not confirmed: the change to {sentTo} may or may not have been saved.
      </p>
      <p className="text-sm">
        Leaving or reloading this page drops this retry. Read the figures again
        before making another change.
      </p>
      <Button type="button" onClick={() => save.mutate(save.variables)}>
        Retry the same change
      </Button>
    </div>
  );
}

function AllowanceDraft({
  usage,
  locked,
  pending,
  canStart,
  onSubmit,
}: {
  usage: ReadableAccountUsage;
  locked: boolean;
  pending: boolean;
  canStart: boolean;
  onSubmit: (command: AllowanceCommand) => void;
}) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('Local development allowance change');
  const [confirmedLimit, setConfirmedLimit] = useState<string | null>(null);

  const limit = setAllowanceSchema.shape.limitMicrousd.safeParse(
    usdToMicrousd(amount),
  ).data;
  const reasonIsValid =
    setAllowanceSchema.shape.reason.safeParse(reason).success;
  const { settledMicrousd, heldMicrousd } = usage.lifetimeUsage;
  const remaining =
    limit === undefined
      ? undefined
      : BigInt(limit) - BigInt(settledMicrousd) - BigInt(heldMicrousd);
  const belowLiabilities = remaining !== undefined && remaining < 0n;
  const canSubmit =
    canStart &&
    limit !== undefined &&
    reasonIsValid &&
    (!belowLiabilities || confirmedLimit === limit);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    onSubmit({
      commandId: crypto.randomUUID(),
      transport: usage.transport,
      body: {
        laneId: usage.laneId,
        accountId: usage.accountId,
        expectedRevision:
          usage.accountPolicy.status === 'effective'
            ? usage.accountPolicy.revision
            : '0',
        limitMicrousd: limit,
        reason,
      },
    });
  };

  return (
    <form
      aria-label="Set allowance"
      onSubmit={submit}
      className="max-w-sm space-y-3"
    >
      <h3 className="font-semibold">Set sponsored lifetime allowance</h3>
      <p>For the {TRANSPORT_LABEL[usage.transport]}.</p>
      <Field>
        <FieldLabel htmlFor="allowance-usd">
          New total allowance (USD)
        </FieldLabel>
        <Input
          id="allowance-usd"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          disabled={locked}
          aria-invalid={amount !== '' && limit === undefined}
          onChange={(event) => setAmount(event.target.value)}
        />
        <FieldDescription>
          The whole lifetime cap, not an amount to add.
        </FieldDescription>
        {amount !== '' && limit === undefined && (
          <FieldError>
            Enter a plain amount with at most 6 decimal places.
          </FieldError>
        )}
      </Field>
      <Field>
        <FieldLabel htmlFor="allowance-reason">Reason</FieldLabel>
        <Input
          id="allowance-reason"
          value={reason}
          disabled={locked}
          aria-invalid={!reasonIsValid}
          onChange={(event) => setReason(event.target.value)}
        />
        {!reasonIsValid && <FieldError>A short reason is required.</FieldError>}
      </Field>
      {remaining !== undefined && (
        <p>
          Remaining after this change: {formatUsd(remaining)}. A preview from
          the figures above, not a reservation.
        </p>
      )}
      {belowLiabilities && (
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={confirmedLimit === limit}
            disabled={locked}
            onCheckedChange={(checked) =>
              setConfirmedLimit(checked ? (limit ?? null) : null)
            }
          />
          This is below what is already settled and held. Those amounts remain
          owed.
        </label>
      )}
      <Button type="submit" disabled={!canSubmit}>
        {pending ? 'Saving…' : 'Set allowance'}
      </Button>
    </form>
  );
}
