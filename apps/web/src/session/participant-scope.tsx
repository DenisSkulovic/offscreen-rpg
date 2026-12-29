'use client';

import { OwnerScope } from '@offscreen/authn-web';
import {
  describeKeptText,
  forgetTypedText,
  TypedTextGuard,
} from '@offscreen/stories-web';
import type { ReactNode } from 'react';

interface ParticipantScopeProps {
  ownerTag: string;
  accountTag: string;
  children: ReactNode;
}

/**
 * The owner scope of the participant area, wired to what the tab keeps of a person's text, which
 * no package may wire to the other (WEB-83).
 */
export function ParticipantScope({
  ownerTag,
  accountTag,
  children,
}: ParticipantScopeProps) {
  return (
    <OwnerScope
      ownerTag={ownerTag}
      onSignedOut={forgetTypedText}
      describeKept={() => describeKeptText(accountTag)}
    >
      <TypedTextGuard accountTag={accountTag} />
      {children}
    </OwnerScope>
  );
}
