'use client';

import { useRef, useState, type SubmitEvent } from 'react';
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
import type { ChangeAvailability } from '../hooks/use-change-save';
import { formatUsd, usdToMicrousd } from '../money';
import type { AllowanceCommand } from '../queries';
import { ReasonField } from './reason-field';

/** The limit a new change sets: exactly the account, mode and version just read. */
export type ChangeTarget = Pick<
  SetAllowance,
  'mode' | 'accountId' | 'expectedVersion'
>;

export interface AllowanceDraftProps {
  target: ChangeTarget;
  /** What the chosen limit already counts; undefined while the limit is not set. */
  countedMicrousd: string | undefined;
  availability: ChangeAvailability;
  onSubmit: (command: AllowanceCommand) => void;
}

/** The typed limit and its reason, checked when the button is pressed (ADW-13 to ADW-18). */
export function AllowanceDraft({
  target,
  countedMicrousd,
  availability,
  onSubmit,
}: AllowanceDraftProps) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  // Which limit was confirmed, so another amount needs confirming again.
  const [confirmedLimit, setConfirmedLimit] = useState<string | null>(null);
  const [isPressed, setIsPressed] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const confirmationRef = useRef<HTMLElement>(null);

  const limit = parse('limitMicrousd', usdToMicrousd(amount));
  const validReason = parse('reason', reason);
  const remaining = remainingAfter(limit, countedMicrousd);
  const isBelowCounted = remaining !== undefined && remaining < 0n;
  const isUnconfirmed = isBelowCounted && confirmedLimit !== limit;
  const isLocked = availability === 'sending' || availability === 'unconfirmed';

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (availability !== 'ready') {
      return;
    }
    setIsPressed(true);
    if (limit === undefined) {
      amountRef.current?.focus();
    } else if (validReason === undefined) {
      reasonRef.current?.focus();
    } else if (isUnconfirmed) {
      confirmationRef.current?.focus();
    } else {
      onSubmit({
        commandId: crypto.randomUUID(),
        body: { ...target, limitMicrousd: limit, reason: validReason },
      });
    }
  };

  return (
    <form
      aria-label="Set limit"
      noValidate
      onSubmit={handleSubmit}
      className="max-w-sm space-y-3"
    >
      <Field invalid={isPressed && limit === undefined} disabled={isLocked}>
        <FieldLabel>New lifetime limit (USD)</FieldLabel>
        <Input
          ref={amountRef}
          name="amount"
          inputMode="decimal"
          autoComplete="off"
          required
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value);
          }}
        />
        <FieldDescription>
          The whole lifetime limit, not an amount to add.
        </FieldDescription>
        {isPressed && limit === undefined && (
          <FieldError>
            Enter a plain amount with at most 6 decimal places.
          </FieldError>
        )}
      </Field>
      <ReasonField
        ref={reasonRef}
        value={reason}
        invalid={isPressed && validReason === undefined}
        disabled={isLocked}
        onChange={setReason}
      />
      {remaining !== undefined && (
        <p>
          Remaining after this change: {formatUsd(remaining)}. A preview from
          the figures above, not a reservation.
        </p>
      )}
      {isBelowCounted && (
        <Field invalid={isPressed && isUnconfirmed} disabled={isLocked}>
          <div className="flex items-center gap-2">
            <Checkbox
              ref={confirmationRef}
              checked={!isUnconfirmed}
              onCheckedChange={(checked) => {
                setConfirmedLimit(checked ? (limit ?? null) : null);
              }}
            />
            <FieldLabel className="font-normal">
              This is below what the limit already counts (settled and held).
              Those amounts remain owed.
            </FieldLabel>
          </div>
          {isPressed && isUnconfirmed && (
            <FieldError>Confirm this, or enter a higher limit.</FieldError>
          )}
        </Field>
      )}
      <Button
        type="submit"
        pending={availability === 'sending'}
        disabled={availability !== 'ready'}
      >
        Set limit
      </Button>
      {availability === 'stale' && (
        <p className="text-sm text-muted-foreground">
          The limit can be changed once the figures are read again.
        </p>
      )}
    </form>
  );
}

/** The value as the command accepts it, or undefined. */
const parse = (field: 'limitMicrousd' | 'reason', value: string | null) =>
  setAllowanceSchema.shape[field].safeParse(value).data;

/** What the new limit would leave of the figures on screen (ADW-16). */
function remainingAfter(
  limit: string | undefined,
  countedMicrousd: string | undefined,
): bigint | undefined {
  return limit === undefined || countedMicrousd === undefined
    ? undefined
    : BigInt(limit) - BigInt(countedMicrousd);
}
