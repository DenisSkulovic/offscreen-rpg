'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import {
  setAllowanceSchema,
  type Mode,
  type SetAllowance,
} from '@offscreen/admin/schemas';
import {
  Button,
  Checkbox,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  RadioGroup,
  RadioGroupItem,
} from '@offscreen/design-system';
import { formatUsd, usdToMicrousd } from '../money';
import {
  accountUsageOptions,
  notSavedReason,
  sendAllowance,
  type AllowanceCommand,
} from '../queries';
import {
  accountLifetimeLimit,
  MODE_MEANING,
  MODE_NAME,
  type ReadableAccountUsage,
} from './usage-view';

export type AllowanceFormProps = {
  ownerTag: string;
  targetUserId: string;
  /** The latest figures for this form's one account. */
  usage: ReadableAccountUsage;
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
 * account, so another account, or none, discards it. It lives above the draft, so a refresh
 * that shows a new version of the chosen limit empties the draft but keeps an unconfirmed
 * change and its retry.
 */
export function AllowanceForm({
  ownerTag,
  targetUserId,
  usage,
  figuresAreCurrent,
}: AllowanceFormProps) {
  const save = useAllowanceSave(ownerTag, targetUserId);
  const [mode, setMode] = useState<Mode>('scripted');
  const refusal = save.isError ? notSavedReason(save.error) : undefined;
  const unconfirmed = save.isError && !refusal;
  const locked = save.isPending || unconfirmed;
  const current = accountLifetimeLimit(usage.modes[mode]);
  const target: ChangeTarget = {
    mode,
    accountId: usage.accountId,
    expectedVersion: current?.version ?? null,
  };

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
      {/* Another mode, or another version of its limit, starts an empty draft. */}
      <AllowanceDraft
        key={`${mode} ${target.expectedVersion}`}
        target={target}
        countedMicrousd={current?.countedMicrousd}
        onModeChange={setMode}
        locked={locked}
        pending={save.isPending}
        canStart={figuresAreCurrent && !locked}
        onSubmit={(command) => save.mutate(command)}
      />
      <AllowanceOutcome save={save} refusal={refusal} />
    </div>
  );
}

/** What became of the frozen command, named by the mode it was sent to. */
function AllowanceOutcome({
  save,
  refusal,
}: {
  save: AllowanceSave;
  refusal: string | undefined;
}) {
  const sentTo = `the ${save.variables?.body.mode} mode`;
  if (save.isSuccess) {
    return (
      <p role="status">
        {save.data.status === 'applied' ? 'Saved' : 'Already saved'} to {sentTo}{' '}
        as version {save.data.version}.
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

/** The limit a new change sets: exactly the account, mode and version just read. */
type ChangeTarget = Pick<
  SetAllowance,
  'mode' | 'accountId' | 'expectedVersion'
>;

function AllowanceDraft({
  target,
  countedMicrousd,
  onModeChange,
  locked,
  pending,
  canStart,
  onSubmit,
}: {
  target: ChangeTarget;
  /** What the chosen limit already counts; undefined while the limit is not set. */
  countedMicrousd: string | undefined;
  onModeChange: (mode: Mode) => void;
  locked: boolean;
  pending: boolean;
  canStart: boolean;
  onSubmit: (command: AllowanceCommand) => void;
}) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('Local development limit change');
  const [confirmedLimit, setConfirmedLimit] = useState<string | null>(null);

  const limit = setAllowanceSchema.shape.limitMicrousd.safeParse(
    usdToMicrousd(amount),
  ).data;
  const amountIsInvalid = amount !== '' && limit === undefined;
  const reasonIsValid =
    setAllowanceSchema.shape.reason.safeParse(reason).success;
  const remaining =
    limit === undefined || countedMicrousd === undefined
      ? undefined
      : BigInt(limit) - BigInt(countedMicrousd);
  const belowCounted = remaining !== undefined && remaining < 0n;
  const canSubmit =
    canStart &&
    limit !== undefined &&
    reasonIsValid &&
    (!belowCounted || confirmedLimit === limit);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }
    onSubmit({
      commandId: crypto.randomUUID(),
      body: { ...target, limitMicrousd: limit, reason },
    });
  };

  return (
    <form
      aria-label="Set limit"
      onSubmit={submit}
      className="max-w-sm space-y-3"
    >
      <h3 className="font-semibold">Set the account&apos;s lifetime limit</h3>
      <RadioGroup
        aria-label="Mode"
        value={target.mode}
        disabled={locked}
        onValueChange={(value) => onModeChange(value as Mode)}
      >
        {(['scripted', 'live'] as const).map((option) => (
          <label key={option} className="flex items-center gap-2">
            <RadioGroupItem value={option} />
            {MODE_NAME[option]}
          </label>
        ))}
      </RadioGroup>
      <p>{`Sets the ${target.mode} mode's account lifetime limit (${MODE_MEANING[target.mode]}).`}</p>
      <Field>
        <FieldLabel htmlFor="allowance-usd">
          New lifetime limit (USD)
        </FieldLabel>
        <Input
          id="allowance-usd"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          disabled={locked}
          aria-invalid={amountIsInvalid}
          onChange={(event) => setAmount(event.target.value)}
        />
        <FieldDescription>
          The whole lifetime limit, not an amount to add.
        </FieldDescription>
        {amountIsInvalid && (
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
      {belowCounted && (
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={confirmedLimit === limit}
            disabled={locked}
            onCheckedChange={(checked) =>
              setConfirmedLimit(checked ? (limit ?? null) : null)
            }
          />
          This is below what the limit already counts (settled and held). Those
          amounts remain owed.
        </label>
      )}
      <Button type="submit" disabled={!canSubmit}>
        {pending ? 'Saving…' : 'Set limit'}
      </Button>
    </form>
  );
}
