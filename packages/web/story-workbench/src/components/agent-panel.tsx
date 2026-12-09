import {
  Button,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@offscreen/design-system';
import type {
  AttemptExpensePage,
  InspectionEffect,
  InspectionStep,
  Workbench,
} from '@offscreen/story-play/schemas';
import type { DevConnection, Preview } from '../live/use-dev-events';
import { AttemptSelector } from './attempt-selector';
import { ContextView } from './context-view';
import { PreviewPane } from './preview-pane';
import { Timeline } from './timeline';
import { UsageView } from './usage-view';

const TABS = {
  execution: 'Execution',
  usage: 'Usage',
  preview: 'Live preview',
} as const;
export type AgentTab = keyof typeof TABS;

export type AgentPanelProps = {
  /** Absent while it is being read, or after a read failed. */
  workbench: Workbench | undefined;
  readFailed: boolean;
  onRetry: () => void;
  connection: DevConnection;
  preview: Preview | undefined;
  previewUnavailable: boolean;
  steps: readonly InspectionStep[];
  effects: readonly InspectionEffect[];
  hasMoreRows: boolean;
  onMoreRows: () => void;
  /** The attempt the developer picked; absent while following the latest. */
  pickedAttempt: string | undefined;
  onPickAttempt: (attemptId: string | undefined) => void;
  tab: AgentTab;
  onTabChange: (tab: AgentTab) => void;
  usage: {
    loading: boolean;
    readFailed: boolean;
    onRetry: () => void;
    pages: readonly AttemptExpensePage[];
    hasMore: boolean;
    onMore: () => void;
  };
};

export function AgentPanel({
  workbench,
  readFailed,
  onRetry,
  connection,
  preview,
  previewUnavailable,
  steps,
  effects,
  hasMoreRows,
  onMoreRows,
  pickedAttempt,
  onPickAttempt,
  tab,
  onTabChange,
  usage,
}: Readonly<AgentPanelProps>) {
  const selected = workbench?.selected;
  const attemptId = selected?.attemptId ?? undefined;
  return (
    <div className="space-y-4">
      <h2 className="font-semibold">Agent execution</h2>
      {readFailed && (
        <div role="alert" className="space-y-2">
          <p>The workbench could not be read right now.</p>
          <Button type="button" onClick={onRetry}>
            Try again
          </Button>
        </div>
      )}
      {pickedAttempt && (
        <Button
          type="button"
          variant="outline"
          onClick={() => onPickAttempt(undefined)}
        >
          Follow latest
        </Button>
      )}
      {!workbench ? (
        !readFailed && (
          <div role="status" aria-label="Loading the workbench">
            <span className="sr-only">Loading the workbench</span>
            <Skeleton className="h-40 w-full" />
          </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <AttemptSelector
              attempts={workbench.attempts}
              value={attemptId}
              onChange={onPickAttempt}
            />
            {workbench.attemptsTruncated && (
              <span>Older attempts not listed</span>
            )}
          </div>
          <p>
            Phase: {workbench.phase}
            {selected?.status && ` · Status: ${selected.status}`}
            {selected?.startState && ` · Start: ${selected.startState}`}
            {selected?.heldReason && ` · Held: ${selected.heldReason}`}
            {selected?.failureCode && ` · Failure: ${selected.failureCode}`}
            {` · Live: ${connection}`}
          </p>
          <Tabs
            value={tab}
            onValueChange={(value) => onTabChange(value as AgentTab)}
          >
            <TabsList aria-label="Workbench views">
              {(Object.keys(TABS) as AgentTab[]).map((name) => (
                <TabsTrigger key={name} value={name}>
                  {TABS[name]}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="preview">
              <PreviewPane
                unavailable={previewUnavailable}
                connection={connection}
                preview={preview?.attemptId === attemptId ? preview : undefined}
              />
            </TabsContent>
            <TabsContent value="usage">
              <UsageView hasAttempt={!!attemptId} {...usage} />
            </TabsContent>
            <TabsContent value="execution" className="space-y-4">
              <ContextView context={workbench.context} />
              <Timeline
                sections={workbench.sections}
                steps={steps}
                effects={effects}
              />
              {hasMoreRows && (
                <Button type="button" variant="outline" onClick={onMoreRows}>
                  More rows
                </Button>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </div>
  );
}
