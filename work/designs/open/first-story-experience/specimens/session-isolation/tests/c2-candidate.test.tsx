import { vi } from 'vitest';
import { suite } from './c2.suite';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));
// The real screens run over the candidate modules.
vi.mock('@repo/packages/web/story-play/src/queries', () => import('../candidate/queries'));
vi.mock('@repo/packages/web/story-play/src/use-command', () => import('../candidate/use-command'));
suite('candidate');
