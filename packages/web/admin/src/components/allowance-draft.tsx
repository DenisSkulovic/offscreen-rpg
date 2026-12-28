'use client';

import { useState, type SubmitEvent } from 'react';
import {
  setAllowanceSchema,
  type LimitUsage,
  type SetAllowance,
} from '@offscreen/admin/schemas';
import {
  Button,
  Checkbox,
  Field,
  FieldError,
  FieldLabel,
} from '@offscreen/design-system';
import type { ChangeAvailability } from '../hooks/use-change-save';
import { formatUsd, usdToMicrousd } from '../money';
import type { AllowanceCommand } from '../queries';
import { AMOUNT, focusField, REASON, TextField } from './text-field';

/** The limit a new change sets: exactly the account, mode and version just read. */
export type ChangeTarget = Pick<
  SetAllowance,
  'mode' | 'accountId' | 'expectedVersion'
>;

export interface AllowanceDraftProps {
  target: ChangeTarget;
  /** The chosen limit as just read; undefined while it is not set. */
  current: Pick<LimitUsage, 'limitMicrousd' | 'countedMicrousd'> | undefined;
  availability: ChangeAvailability;
  /** A change is in doubt: nothing here can be edited. */
  isLocked: boolean;
  onSubmit: (command: AllowanceCommand) => void;
}

/** The typed limit and its reason, checked when the button is pressed (ADW-13 to ADW-15, ADW-18). */
export function AllowanceDraft({
  target,
  current,
  availability,
  isLocked,
  onSubmit,
}: AllowanceDraftProps) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  // Which limit was confirmed, so another amount needs confirming again.
  const [confirmedLimit, setConfirmedLimit] = useState<string | null>(null);
  const [isPressed, setIsPressed] = useState(false);
  const draft = readDraft(amount, reason, current, confirmedLimit);
  const problems = isPressed ? draft.problems : [];

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (availability !== 'ready') {
      return;
    }
    if (draft.values) {
      const body = { ...target, ...draft.values };
      onSubmit({ commandId: crypto.randomUUID(), body });
    } else {
      setIsPressed(true);
      focusField(event.currentTarget, draft.problems[0]);
    }
  };

  return (
    <form
      aria-label="Set limit"
      noValidate
      onSubmit={handleSubmit}
      className="max-w-sm space-y-3"
    >
      <TextField
        {...AMOUNT}
        value={amount}
        invalid={problems.includes('amount')}
        disabled={isLocked}
        onChange={setAmount}
      />
      <TextField
        {...REASON}
        value={reason}
        invalid={problems.includes('reason')}
        disabled={isLocked}
        onChange={setReason}
      />
      <LimitChange from={current?.limitMicrousd} to={draft.limit} />
      <Headroom
        draft={draft}
        invalid={problems.includes('confirmation')}
        disabled={isLocked}
        onConfirm={setConfirmedLimit}
      />
      <SubmitLimit availability={availability} />
    </form>
  );
}

const remainingAfter = (limit?: string, countedMicrousd?: string) =>
  limit === undefined || countedMicrousd === undefined
    ? undefined
    : BigInt(limit) - BigInt(countedMicrousd);

/** What is typed as the command takes it, what is still wrong with it, and what it would leave (ADW-15). */
function readDraft(
  amount: string,
  typedReason: string,
  current: AllowanceDraftProps['current'],
  confirmedLimit: string | null,
) {
  const { limitMicrousd, reason } = setAllowanceSchema.shape;
  const limit = limitMicrousd.safeParse(usdToMicrousd(amount)).data;
  const valid = reason.safeParse(typedReason).data;
  const remaining = remainingAfter(limit, current?.countedMicrousd);
  const isBelowCounted = remaining !== undefined && remaining < 0n;
  const isConfirmed = !isBelowCounted || confirmedLimit === limit;
  return {
    limit,
    remaining,
    isConfirmed,
    /** The fields that keep it from being sent, in the order of the form. */
    problems: [
      limit === undefined && 'amount',
      valid === undefined && 'reason',
      !isConfirmed && 'confirmation',
    ].filter((name) => name !== false),
    values:
      limit === undefined || valid === undefined || !isConfirmed
        ? undefined
        : { limitMicrousd: limit, reason: valid },
  };
}

/** Which limit the typed amount replaces, or that there is none to replace (ADW-84). */
function LimitChange({
  from,
  to,
}: {
  from: string | undefined;
  to: string | undefined;
}) {
  if (to === undefined) {
    return null;
  }
  return (
    <p>
      {from === undefined
        ? `No lifetime limit is set in this mode yet. The first one will be ${formatUsd(to)}.`
        : `Lifetime limit from ${formatUsd(from)} to ${formatUsd(to)}.`}
    </p>
  );
}

interface HeadroomProps {
  draft: ReturnType<typeof readDraft>;
  invalid: boolean;
  disabled: boolean;
  onConfirm: (limit: string | null) => void;
}

/** The preview of what remains, and the confirmation a limit below the counted amount needs (ADW-15). */
function Headroom({
  draft: { limit, remaining, isConfirmed },
  invalid,
  disabled,
  onConfirm,
}: HeadroomProps) {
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
        <Field invalid={invalid} disabled={disabled}>
          <div className="flex items-center gap-2">
            <Checkbox
              data-field="confirmation"
              checked={isConfirmed}
              onCheckedChange={(checked) => {
                onConfirm(checked && limit ? limit : null);
              }}
            />
            <FieldLabel className="font-normal">
              This is below what the limit already counts (settled and held).
              Those amounts remain owed.
            </FieldLabel>
          </div>
          {invalid && (
            <FieldError>Confirm this, or enter a higher limit.</FieldError>
          )}
        </Field>
      )}
    </>
  );
}

function SubmitLimit({ availability }: { availability: ChangeAvailability }) {
  return (
    <>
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
    </>
  );
}
