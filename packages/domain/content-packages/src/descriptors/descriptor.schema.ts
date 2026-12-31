import { z } from 'zod';

export const starterKeySchema = z.string().regex(/^[a-z0-9-]{1,64}$/);
