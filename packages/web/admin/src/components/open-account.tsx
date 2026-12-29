'use client';

import { useRouter } from 'next/navigation';
import { useState, type SubmitEvent } from 'react';
import { userIdSchema } from '@offscreen/admin/schemas';
import { askBeforeLeaving, Button } from '@offscreen/design-system';
import { accountHref } from '../address';
import { focusField, TextField } from './text-field';

const REFERENCE = {
  name: 'reference',
  label: 'Account reference',
  help: 'The user ID, as an account’s page shows it.',
  problem: 'Enter an account reference: one line of at most 256 bytes.',
};

/** In an address these two mean another page, however they are encoded. */
const DOT_SEGMENTS = new Set(['.', '..']);

/** Opens one account by its reference; nothing is asked of the server before its page (ADW-87). */
export function OpenAccount() {
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [isPressed, setIsPressed] = useState(false);
  const parsed = userIdSchema.safeParse(typed.trim()).data;
  const reference = DOT_SEGMENTS.has(parsed ?? '') ? undefined : parsed;

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reference === undefined) {
      setIsPressed(true);
      focusField(event.currentTarget, REFERENCE.name);
      return;
    }
    // As a link of Control does (ADW-23).
    const leaving = new Event('leave', { cancelable: true });
    askBeforeLeaving(leaving);
    if (!leaving.defaultPrevented) {
      router.push(accountHref(reference));
    }
  };

  return (
    <form
      aria-label="Open an account"
      noValidate
      onSubmit={handleSubmit}
      className="max-w-sm space-y-3"
    >
      <TextField
        {...REFERENCE}
        value={typed}
        invalid={isPressed && reference === undefined}
        onChange={setTyped}
      />
      <Button type="submit" variant="outline">
        Open account
      </Button>
    </form>
  );
}
