import { cn } from 'cn';

/** Adds `classes` to a caller's `className`; a function stays a function of the state (DS-34). */
export function mergeClassName<State>(
  classes: string | undefined,
  className: string | ((state: State) => string | undefined) | undefined,
) {
  return typeof className === 'function'
    ? (state: State) => cn(classes, className(state))
    : cn(classes, className);
}
