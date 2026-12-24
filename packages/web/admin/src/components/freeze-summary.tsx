import type { FreezeState } from '@offscreen/admin/schemas';
import { LocalTime } from '@offscreen/design-system';

interface FreezeSummaryProps {
  subject: 'This account' | 'The whole platform';
  state: FreezeState | null;
}

/** Whether spending is frozen, and the last change that said so (ADW-35). */
export function FreezeSummary({ subject, state }: FreezeSummaryProps) {
  return (
    <div>
      <p>{`${subject} is ${state?.frozen ? 'frozen' : 'not frozen'}.`}</p>
      <p className="text-sm wrap-break-word text-muted-foreground">
        {state ? (
          <>
            Last change: {state.frozen ? 'frozen' : 'unfrozen'} by{' '}
            {state.operatorId} on <LocalTime iso={state.changedAt} />:{' '}
            <span dir="auto">{state.reason}</span>
          </>
        ) : (
          'No freeze was ever recorded.'
        )}
      </p>
    </div>
  );
}
