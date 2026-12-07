import { vi } from 'vitest';
import { suite } from './c2.suite';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, push() {} }) }));
suite('incumbent');
