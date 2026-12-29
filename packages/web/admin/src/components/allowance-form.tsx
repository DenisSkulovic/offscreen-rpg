'use client';

import { useState } from 'react';
import {
  modeSchema,
  type AccountUsage,
  type LimitUsage,
  type Mode,
  type ModeUsage,
} from '@offscreen/admin/schemas';
import {
  Field,
  FieldDescription,
  FieldItem,
  FieldLabel,
  FieldTitle,
  RadioGroup,
  RadioGroupItem,
} from '@offscreen/design-system';
import { useChangeSave } from '../hooks/use-change-save';
import {
  accountLifetimeLimit,
  isEverything,
  MODE_MEANING,
  MODE_NAME,
} from '../modes';
import {
  accountMoneyKey,
  accountUsageOptions,
  sendAllowance,
  type AllowanceCommand,
} from '../queries';
import { notSavedReason } from '../refusals';
import { AllowanceDraft, type ChangeTarget } from './allowance-draft';
import { ChangeOutcome } from './change-outcome';
import { ControlSection } from './control-section';

interface AllowanceFormProps {
  ownerTag: string;
  targetUserId: string;
  /** The latest figures: of this form's one account, or that there is none yet. */
  usage: AccountUsage;
  /** False while a read is running or has failed: no new change may start then. */
  current: boolean;
  /** The figures may no longer be read: only what became of the change is shown (ADW-62). */
  gone?: boolean;
}

/**
 * The one change in flight and its outcome for one account. The caller keys it by that account,
 * so another account, or none where there was one, discards it. It lives above the draft, so a
 * refresh that shows a new version of the chosen limit empties the draft but keeps an unconfirmed
 * change and its retry (ADW-22).
 */
export function AllowanceForm({
  ownerTag,
  targetUserId,
  usage,
  current,
  gone = false,
}: AllowanceFormProps) {
  const { change, availability, isLocked, send } =
    useChangeSave<AllowanceCommand>({
      request: (command, signal) =>
        sendAllowance(ownerTag, targetUserId, command, signal),
      // A first limit also makes the account, which the freeze then speaks of.
      readKey:
        usage.status === 'missingAccount'
          ? accountMoneyKey(ownerTag, targetUserId)
          : accountUsageOptions(ownerTag, targetUserId).queryKey,
      current,
      notSavedReason,
    });
  const [mode, setMode] = useState<Mode>('scripted');
  const { target, limit, countedMicrousd } = changeTarget(usage, mode);
  // Nothing was sent, so there is nothing left to say.
  if (gone && change.status === 'idle') {
    return null;
  }

  return (
    <ControlSection title="Set the account's lifetime limit" level={3}>
      {!gone && (
        <ModeChoice mode={mode} disabled={isLocked} onChange={setMode} />
      )}
      {/* In the same place whether or not the figures are gone, so it is not drawn again. */}
      <ChangeOutcome
        change={change}
        target={(command) => `the ${command.body.mode} mode`}
        onRetry={send}
      />
      {/* Another account, mode or version of its limit starts an empty draft. */}
      {!gone && (
        <AllowanceDraft
          key={`${target.accountId ?? 'none'} ${mode} ${target.expectedVersion ?? 'not set'}`}
          target={target}
          limitMicrousd={limit?.limitMicrousd}
          countedMicrousd={countedMicrousd}
          availability={availability}
          isLocked={isLocked}
          onSubmit={send}
        />
      )}
    </ControlSection>
  );
}

interface ModeChoiceProps {
  mode: Mode;
  disabled: boolean;
  onChange: (mode: Mode) => void;
}

function ModeChoice({ mode, disabled, onChange }: ModeChoiceProps) {
  return (
    <Field disabled={disabled}>
      <FieldTitle>Mode</FieldTitle>
      <RadioGroup
        value={mode}
        onValueChange={(value) => {
          onChange(modeSchema.parse(value));
        }}
      >
        {modeSchema.options.map((option) => (
          <FieldItem key={option}>
            <RadioGroupItem value={option} />
            <FieldLabel>{MODE_NAME[option]}</FieldLabel>
          </FieldItem>
        ))}
      </RadioGroup>
      <FieldDescription>{`Sets the ${mode} mode's account lifetime limit (${MODE_MEANING[mode]}).`}</FieldDescription>
    </Field>
  );
}

/** What a change of this mode would replace: the account, or none, and its limit's version. */
function changeTarget(usage: AccountUsage, mode: Mode) {
  const account = usage.status === 'account' ? usage : null;
  const figures = account?.modes[mode];
  const limit = figures && accountLifetimeLimit(figures);
  const target: ChangeTarget = {
    mode,
    accountId: account?.accountId ?? null,
    expectedVersion: limit?.version ?? null,
  };
  return { target, limit, countedMicrousd: countedBy(figures, limit) };
}

/** What the limit counts; a first one counts all that the mode has spent before (ADW-79). */
function countedBy(
  figures: ModeUsage | undefined,
  limit: LimitUsage | undefined,
): string | undefined {
  if (limit) {
    return limit.countedMicrousd;
  }
  const all = figures?.spending.scopes.find(({ scope }) => isEverything(scope));
  return all && String(BigInt(all.settledMicrousd) + BigInt(all.heldMicrousd));
}
