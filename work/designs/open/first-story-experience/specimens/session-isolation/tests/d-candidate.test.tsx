import { vi } from 'vitest';
import { suite } from './d.suite';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));
vi.mock('@repo/packages/web/story-play/src/queries', () => import('../candidate/queries'));
vi.mock('@repo/packages/web/story-play/src/use-command', () => import('../candidate/use-command'));
suite('B/C candidate (no storage correction applied)');
