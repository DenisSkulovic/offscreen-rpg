import { StepFailed } from './failures.errors.js';

/** Names the step of whatever this work throws. */
export async function inStep<T>(step: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw new StepFailed(step, error);
  }
}
