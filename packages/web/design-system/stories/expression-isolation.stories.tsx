import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';

type Status = 'warm' | 'cold' | 'no-art' | 'conflict';

type ExpressionProps = {
  sourceId: string;
  title: string;
  prose: string;
  choices: ReadonlyArray<{ id: string; label: string }>;
  status: Status;
};

/**
 * Neutral expression fixture for the P3 isolation proof. It renders the exact
 * source ID, title, prose and ordered choice IDs it is given and nothing else:
 * no appearance engine, no game state, no mutation, provider call or wait.
 */
function ExpressionFixture({
  sourceId,
  title,
  prose,
  choices,
  status,
}: ExpressionProps) {
  return (
    <Card data-source-id={sourceId} data-status={status} className="w-96">
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-medium">{title}</h3>
          <Badge variant={status === 'conflict' ? 'destructive' : 'secondary'}>
            {status}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground">{sourceId}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {status === 'no-art' ? null : (
          <div
            aria-hidden="true"
            data-testid="art-slot"
            className="h-16 rounded-md bg-muted"
          />
        )}
        <p className="text-sm">{prose}</p>
        <Select>
          <SelectTrigger aria-label="Choices" className="w-56">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            {choices.map((choice) => (
              <SelectItem key={choice.id} value={choice.id}>
                {choice.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardContent>
    </Card>
  );
}

const meta = {
  title: 'Composition/Expression Isolation',
  component: ExpressionFixture,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof ExpressionFixture>;

export default meta;

type Story = StoryObj<typeof meta>;

const base = {
  sourceId: 'src-0001',
  title: 'The ferry at dusk',
  prose: 'The ferryman waits. Lanterns sway along the shore.',
  choices: [
    { id: 'c-board', label: 'Board the ferry' },
    { id: 'c-wait', label: 'Wait for the next crossing' },
    { id: 'c-leave', label: 'Walk away' },
  ],
} satisfies Omit<ExpressionProps, 'status'>;

export const Default: Story = { args: { ...base, status: 'warm' } };
export const Cold: Story = { args: { ...base, status: 'cold' } };
export const NoArt: Story = { args: { ...base, status: 'no-art' } };
export const Conflict: Story = { args: { ...base, status: 'conflict' } };
