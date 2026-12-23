import { StandardSchemaValidationPipe } from '@nestjs/common';
import { z } from 'zod';

/** Nest's own pipe; the schema is named on the parameter decorator. */
export const VALIDATE = new StandardSchemaValidationPipe();

/** A canonical lowercase UUID path parameter. */
export const uuidParam = z.uuid().lowercase();
