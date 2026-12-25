import { expect, test } from 'vitest';
import { idOf } from './stripe-object.rules.js';

test.each([
  { field: 'cus_1', id: 'cus_1' },
  { field: { id: 'cus_1' }, id: 'cus_1' },
  { field: null, id: null },
  { field: undefined, id: null },
])(
  'BIL-17 the Customer field $field names the Customer $id, expanded or not',
  ({ field, id }) => {
    expect(idOf(field)).toBe(id);
  },
);
