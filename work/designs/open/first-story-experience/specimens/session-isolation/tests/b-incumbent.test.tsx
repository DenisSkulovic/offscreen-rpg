/* eslint-disable -- disposable investigation specimen, not product source */
import { vi } from 'vitest';
import { OwnerScope } from '@repo/packages/web/authn/src/owner-scope';
import { useLaunch } from '@repo/packages/web/stories/src/use-launch';
import { useCommand } from '@repo/packages/web/story-play/src/use-command';
import { nav, suite } from './b.suite';

vi.mock('next/navigation', () => ({ useRouter: () => nav }));
suite('incumbent', { OwnerScope, useCommand, useLaunch });
