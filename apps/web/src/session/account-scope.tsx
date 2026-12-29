'use client';

import { OwnerScope } from '@offscreen/authn-web';
import {
  describeKeptText,
  forgetTypedText,
  TypedTextGuard,
} from '@offscreen/stories-web';
import type { ReactNode } from 'react';

interface AccountScopeProps {
  ownerTag: string;
  accountTag: string;
  children: ReactNode;
}

/**
 * The owner scope of a signed-in area, wired to what the tab keeps of a person's text, which no
 * package may wire to the other (WEB-83).
 */
export function AccountScope({
  ownerTag,
  accountTag,
  children,
}: AccountScopeProps) {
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
