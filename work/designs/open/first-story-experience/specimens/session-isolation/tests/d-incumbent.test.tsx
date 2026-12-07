import { vi } from 'vitest';
import { suite } from './d.suite';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));
suite('incumbent');
