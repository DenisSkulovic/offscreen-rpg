import { Alert, AlertTitle } from '@offscreen/design-system';
import { startProblem } from '../refusals';
import type { StartOutcome } from '../start.types';

interface StartProblemsProps {
  outcome: StartOutcome | null;
  /** The tab's record of an earlier start cannot be read. */
  unreadable: boolean;
}

/** Why the last start did not go, or none can. */
export function StartProblems({ outcome, unreadable }: StartProblemsProps) {
  const problem = startProblem(outcome);
  if (problem === null && !unreadable) {
    return null;
  }
  return (
    <Alert role="alert" variant="destructive">
      {problem !== null && <AlertTitle>{problem}</AlertTitle>}
      {unreadable && (
        <AlertTitle>
          This tab cannot read its record of an earlier start, so nothing can be
          sent from it. Allow site storage, or close this tab and open the page
          in a new one.
        </AlertTitle>
      )}
    </Alert>
  );
}
