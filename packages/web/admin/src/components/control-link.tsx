'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { askBeforeLeaving } from '@offscreen/design-system';

/** A link of Control. It asks first when it would leave a change in doubt (ADW-23). */
export function ControlLink(props: ComponentProps<typeof Link>) {
  return <Link {...props} onNavigate={askBeforeLeaving} />;
}
