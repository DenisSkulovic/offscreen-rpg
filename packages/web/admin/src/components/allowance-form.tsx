'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { modeSchema, type Mode } from '@offscreen/admin/schemas';
import {
  Field,
  FieldLabel,
  FieldTitle,
  RadioGroup,
  RadioGroupItem,
} from '@offscreen/design-system';
import {
  accountUsageOptions,
  notSavedReason,
  sendAllowance,
  type AllowanceCommand,
} from '../queries';
import { AllowanceDraft, type ChangeTarget } from './allowance-draft';
import { AllowanceOutcome, type AllowanceSave } from './allowance-outcome';
import {
  accountLifetimeLimit,
  MODE_MEANING,
  MODE_NAME,
  type ReadableAccountUsage,
} from './usage-view';

export interface AllowanceFormProps {
  ownerTag: string;
  targetUserId: string;
  /** The latest figures for this form's one account. */
  usage: ReadableAccountUsage;
  /** False while a read is running or has failed: no new change may start then. */
  figuresAreCurrent: boolean;
}

/** Sends one command and reads the figures again once nothing is in doubt. */
function useAllowanceSave(
  ownerTag: string,
  targetUserId: string,
): AllowanceSave {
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
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [locked]);

  return (
    <section aria-labelledby="allowance-heading" className="space-y-3">
      <h3 id="allowance-heading" className="font-semibold">
        Set the account&apos;s lifetime limit
      </h3>
      <ModeChoice mode={mode} locked={locked} onChange={setMode} />
      {/* Another mode, or another version of its limit, starts an empty draft. */}
      <AllowanceDraft
        key={`${mode} ${target.expectedVersion ?? 'not set'}`}
        target={target}
        countedMicrousd={current?.countedMicrousd}
        locked={locked}
        pending={save.isPending}
        canStart={figuresAreCurrent && !locked}
        onSubmit={(command) => {
          save.mutate(command);
        }}
      />
      <AllowanceOutcome save={save} refusal={refusal} />
    </section>
  );
}

function ModeChoice({
  mode,
  locked,
  onChange,
}: {
  mode: Mode;
  locked: boolean;
  onChange: (mode: Mode) => void;
}) {
  return (
    <>
      <FieldTitle id="allowance-mode">Mode</FieldTitle>
      <RadioGroup
        aria-labelledby="allowance-mode"
        value={mode}
        disabled={locked}
        onValueChange={(value) => {
          onChange(modeSchema.parse(value));
        }}
      >
        {modeSchema.options.map((option) => (
          <Field key={option} orientation="horizontal">
            <RadioGroupItem id={`allowance-mode-${option}`} value={option} />
            <FieldLabel htmlFor={`allowance-mode-${option}`}>
              {MODE_NAME[option]}
            </FieldLabel>
          </Field>
        ))}
      </RadioGroup>
      <p>{`Sets the ${mode} mode's account lifetime limit (${MODE_MEANING[mode]}).`}</p>
    </>
  );
}
