'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { setAllowanceSchema } from '@offscreen/admin/schemas';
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
import type { ReadableAccountUsage } from './usage-view';

export type AllowanceFormProps = {
  ownerTag: string;
  targetUserId: string;
  usage: ReadableAccountUsage;
  /** False while a read is running or has failed: no new change may start then. */
  figuresAreCurrent: boolean;
};

export function AllowanceForm({
  ownerTag,
  targetUserId,
  usage,
  figuresAreCurrent,
}: AllowanceFormProps) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('Local development allowance change');
  const [confirmedLimit, setConfirmedLimit] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const readAgain = () =>
    queryClient.invalidateQueries({
      queryKey: accountUsageOptions(ownerTag, targetUserId).queryKey,
    });

  // `save.variables` is the one frozen command; a retry sends it unchanged.
  const save = useMutation({
    mutationFn: (command: AllowanceCommand) =>
      sendAllowance(ownerTag, targetUserId, command),
    // Never queued while offline and sent later by itself.
    networkMode: 'always',
    retry: false,
    onSuccess: readAgain,
    onError: (error) => (notSavedReason(error) ? readAgain() : undefined),
  });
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
  // An unconfirmed change can still be retried below: that command is already frozen.
  const canSubmit =
    figuresAreCurrent &&
    !locked &&
    limit !== undefined &&
    reasonIsValid &&
    (!belowLiabilities || confirmedLimit === limit);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    save.mutate({
      commandId: crypto.randomUUID(),
      body: {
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
        {save.isPending ? 'Saving…' : 'Set allowance'}
      </Button>

      {save.isSuccess && (
        <p role="status">
          {save.data.status === 'applied' ? 'Saved' : 'Already saved'} as policy
          revision {save.data.resultRevision}.
        </p>
      )}
      {refusal && <p role="alert">{refusal}</p>}
      {unconfirmed && (
        <div role="alert" className="space-y-2">
          <p>Not confirmed: the change may or may not have been saved.</p>
          <p className="text-sm">
            Leaving or reloading this page drops this retry. Read the figures
            again before making another change.
          </p>
          <Button type="button" onClick={() => save.mutate(save.variables)}>
            Retry the same change
          </Button>
        </div>
      )}
    </form>
  );
}
