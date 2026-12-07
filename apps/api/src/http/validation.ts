import { HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { z } from 'zod';

/** Nest's own pipe; the schema is named on the parameter decorator. */
export const VALIDATE = new StandardSchemaValidationPipe();

/** The launch PUT answers 422 for a body outside its schema. */
export const VALIDATE_SEMANTIC = new StandardSchemaValidationPipe({
  errorHttpStatusCode: HttpStatus.UNPROCESSABLE_ENTITY,
});

/** A canonical lowercase UUID path parameter. */
export const uuidParam = z.uuid().lowercase();
