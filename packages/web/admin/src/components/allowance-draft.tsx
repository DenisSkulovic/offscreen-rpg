'use client';

import { useState, type SubmitEvent } from 'react';
import {
  setAllowanceSchema,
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
} from '@offscreen/design-system';
import { formatUsd, usdToMicrousd } from '../money';
import type { AllowanceCommand } from '../queries';

/** The limit a new change sets: exactly the account, mode and version just read. */
export type ChangeTarget = Pick<
  SetAllowance,
  'mode' | 'accountId' | 'expectedVersion'
>;

/** The preview of what remains (ADW-16), and whether a limit below what is counted is confirmed. */
function readHeadroom(
  limit: string | undefined,
  countedMicrousd: string | undefined,
  confirmedLimit: string | null,
) {
  if (limit === undefined || countedMicrousd === undefined) {
    return { remaining: undefined, confirmed: false, settled: true };
  }
  const remaining = BigInt(limit) - BigInt(countedMicrousd);
  const confirmed = confirmedLimit === limit;
  return { remaining, confirmed, settled: remaining >= 0n || confirmed };
}

/** What the typed amount and reason mean, and what a new change would send once complete. */
function readDraft(
  amount: string,
  reason: string,
  countedMicrousd: string | undefined,
  confirmedLimit: string | null,
) {
  const limit = setAllowanceSchema.shape.limitMicrousd.safeParse(
    usdToMicrousd(amount),
  ).data;
  const reasonIsValid =
    setAllowanceSchema.shape.reason.safeParse(reason).success;
  const headroom = readHeadroom(limit, countedMicrousd, confirmedLimit);
  const complete = limit !== undefined && reasonIsValid && headroom.settled;
  return {
    ...headroom,
    limit,
    amountIsInvalid: amount !== '' && limit === undefined,
    // An empty reason is not yet an error; it only keeps the change from being sent.
    reasonIsInvalid: reason !== '' && !reasonIsValid,
    ready: complete ? { limitMicrousd: limit, reason } : undefined,
  };
}

export interface AllowanceDraftProps {
  target: ChangeTarget;
  /** What the chosen limit already counts; undefined while the limit is not set. */
  countedMicrousd: string | undefined;
  locked: boolean;
  pending: boolean;
  canStart: boolean;
  onSubmit: (command: AllowanceCommand) => void;
}

export function AllowanceDraft({
  target,
  countedMicrousd,
  locked,
  pending,
  canStart,
  onSubmit,
}: AllowanceDraftProps) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [confirmedLimit, setConfirmedLimit] = useState<string | null>(null);
  const draft = readDraft(amount, reason, countedMicrousd, confirmedLimit);
  const ready = canStart ? draft.ready : undefined;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (ready) {
      onSubmit({
        commandId: crypto.randomUUID(),
        body: { ...target, ...ready },
      });
    }
  };

  return (
    <form
      aria-label="Set limit"
      onSubmit={submit}
      className="max-w-sm space-y-3"
    >
      <DraftField
        id="allowance-usd"
        label="New lifetime limit (USD)"
        description="The whole lifetime limit, not an amount to add."
        error="Enter a plain amount with at most 6 decimal places."
        invalid={draft.amountIsInvalid}
        decimal
        value={amount}
        locked={locked}
        onChange={setAmount}
      />
      <DraftField
        id="allowance-reason"
        label="Reason"
        description="Recorded with the change."
        error="Enter a reason."
        invalid={draft.reasonIsInvalid}
        value={reason}
        locked={locked}
        onChange={setReason}
      />
      <HeadroomPreview
        draft={draft}
        locked={locked}
        onConfirm={setConfirmedLimit}
      />
      <Button type="submit" disabled={!ready}>
        {pending ? 'Saving…' : 'Set limit'}
      </Button>
    </form>
  );
}

/** A required text field of the draft; it says why its value cannot be sent. */
function DraftField({
  id,
  label,
  description,
  error,
  invalid,
  decimal = false,
  value,
  locked,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  /** Shown while the value is invalid. */
  error: string;
  invalid: boolean;
  decimal?: boolean;
  value: string;
  locked: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        inputMode={decimal ? 'decimal' : undefined}
        autoComplete="off"
        required
        value={value}
        disabled={locked}
        aria-invalid={invalid}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription>{description}</FieldDescription>
      {invalid && <FieldError>{error}</FieldError>}
    </Field>
  );
}

/** The preview of what remains, and the confirmation a limit below the counted amount needs. */
function HeadroomPreview({
  draft: { remaining, confirmed, limit },
  locked,
  onConfirm,
}: {
  draft: ReturnType<typeof readDraft>;
  locked: boolean;
  /** Records which limit was confirmed, so a changed amount needs confirming again. */
  onConfirm: (limit: string | null) => void;
}) {
  if (remaining === undefined) {
    return null;
  }
  return (
    <>
      <p>
        Remaining after this change: {formatUsd(remaining)}. A preview from the
        figures above, not a reservation.
      </p>
      {remaining < 0n && (
        <Field orientation="horizontal">
          <Checkbox
            id="allowance-below-counted"
            checked={confirmed}
            disabled={locked}
            onCheckedChange={(checked) => {
              onConfirm(checked ? (limit ?? null) : null);
            }}
          />
          <FieldLabel htmlFor="allowance-below-counted" className="font-normal">
            This is below what the limit already counts (settled and held).
            Those amounts remain owed.
          </FieldLabel>
        </Field>
      )}
    </>
  );
}
