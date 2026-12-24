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
  const draft = readDraft(amount, reason, countedMicrousd, confirmedLimit);
  const problems = isPressed ? draft.problems : NO_PROBLEMS;
  const isLocked = availability === 'sending' || availability === 'unconfirmed';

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
      focusFirstProblem(event.currentTarget, draft.problems);
    }
  };

  return (
    <form
      aria-label="Set limit"
      noValidate
      onSubmit={handleSubmit}
      className="max-w-sm space-y-3"
    >
      <AmountField
        value={amount}
        invalid={problems.amount}
        disabled={isLocked}
        onChange={setAmount}
      />
      <ReasonField
        value={reason}
        invalid={problems.reason}
        disabled={isLocked}
        onChange={setReason}
      />
      <Headroom
        draft={draft}
        invalid={problems.confirmation}
        disabled={isLocked}
        onConfirm={setConfirmedLimit}
      />
      <SubmitLimit availability={availability} />
    </form>
  );
}

type Problems = ReturnType<typeof readDraft>['problems'];

const NO_PROBLEMS: Problems = {
  amount: false,
  reason: false,
  confirmation: false,
};

/** Takes the operator to the first field that needs something, in the order of the form. */
function focusFirstProblem(form: HTMLFormElement, problems: Problems) {
  const later = problems.reason ? '[name="reason"]' : '[role="checkbox"]';
  form
    .querySelector<HTMLElement>(problems.amount ? '[name="amount"]' : later)
    ?.focus();
}

/** What is typed as the command takes it, what is still wrong with it, and what it would leave (ADW-16). */
function readDraft(
  amount: string,
  typedReason: string,
  countedMicrousd: string | undefined,
  confirmedLimit: string | null,
) {
  const { limitMicrousd, reason } = setAllowanceSchema.shape;
  const limit = limitMicrousd.safeParse(usdToMicrousd(amount)).data;
  const valid = reason.safeParse(typedReason).data;
  const remaining =
    limit === undefined || countedMicrousd === undefined
      ? undefined
      : BigInt(limit) - BigInt(countedMicrousd);
  const isBelowCounted = remaining !== undefined && remaining < 0n;
  const problems = {
    amount: limit === undefined,
    reason: valid === undefined,
    confirmation: isBelowCounted && confirmedLimit !== limit,
  };
  return {
    limit,
    remaining,
    problems,
    values:
      limit === undefined || valid === undefined || problems.confirmation
        ? undefined
        : { limitMicrousd: limit, reason: valid },
  };
}

interface AmountFieldProps {
  value: string;
  invalid: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
}

function AmountField({ value, invalid, disabled, onChange }: AmountFieldProps) {
  return (
    <Field invalid={invalid} disabled={disabled}>
      <FieldLabel>New lifetime limit (USD)</FieldLabel>
      <Input
        name="amount"
        inputMode="decimal"
        autoComplete="off"
        required
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription>
        The whole lifetime limit, not an amount to add.
      </FieldDescription>
      {invalid && (
        <FieldError>
          Enter a plain amount with at most 6 decimal places.
        </FieldError>
      )}
    </Field>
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
  draft: { limit, remaining, problems },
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
              checked={!problems.confirmation}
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
