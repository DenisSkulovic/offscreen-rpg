import { vi } from 'vitest';
// The latch alone: the production scope plus one AbortSignal; no reload, no page boundary.
import { OwnerScope } from '../candidate/owner-scope-meta';
import { useCommand } from '../candidate/use-command';
import { useLaunch } from '../candidate/use-launch';
import { nav, suite } from './b.suite';

vi.mock('next/navigation', () => ({ useRouter: () => nav }));
suite('latch candidate', { OwnerScope, useCommand, useLaunch });
