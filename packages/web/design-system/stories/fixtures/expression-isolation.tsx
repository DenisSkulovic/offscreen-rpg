'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';

export type Appearance = 'warm' | 'cold' | 'no-art' | 'conflict';

/**
 * Synthetic H01 expression-isolation fixture (P3). The reading, choices and
 * their authority are fixed; only a decorative art subtree changes with the
 * appearance control. No appearance engine, no game state, no provider.
 *
 * Observable contract (used by `test/browser/qualify.mjs`):
 * - root `[data-testid="expression-fixture"]` carries the immutable fields
 *   `data-source-id`, `data-reader-role`, `data-permission`, `data-status`,
 *   `data-choice-ids` and `data-target-ids`, plus `data-appearance`;
 * - `Choice` select (portalled) lists the three choices in order; `c-leave`
 *   is disabled; `[data-testid="selected-id"]` shows the selection or `none`;
 * - appearance radios `Warm`, `Cold`, `No art`, `Conflict`;
 * - `[data-testid="art"]` exists unless `no-art`; its computed background
 *   differs between warm and cold; under `conflict` only its subtree defines
 *   `--primary`, `--ring`, `--popover`, `--destructive` locally;
 * - counters `commands`, `mutations`, `charges`, `false-waits`, `plot`
 *   (`[data-counter="<name>"]`); only the explicit `Run synthetic command`
 *   control changes `commands`, and an appearance change changes none.
 */
export const EXPRESSION = {
  sourceId: 'src-0001',
  title: 'The ferry at dusk',
  prose: 'The ferryman waits. Lanterns sway along the shore.',
  readerRole: 'reader',
  permission: 'choose',
  status: 'Ready',
  choices: [
    {
      id: 'c-board',
      targetId: 't-ferry',
      label: 'Board the ferry',
      disabled: false,
    },
    {
      id: 'c-wait',
      targetId: 't-pier',
      label: 'Wait for the next crossing',
      disabled: false,
    },
    {
      id: 'c-leave',
      targetId: 't-road',
      label: 'Walk away',
      disabled: true,
    },
  ],
} as const;

const CHOICE_ITEMS = EXPRESSION.choices.map((choice) => ({
  value: choice.id,
  label: choice.label,
}));

const APPEARANCES: ReadonlyArray<{ id: Appearance; label: string }> = [
  { id: 'warm', label: 'Warm' },
  { id: 'cold', label: 'Cold' },
  { id: 'no-art', label: 'No art' },
  { id: 'conflict', label: 'Conflict' },
];

const COUNTERS = ['commands', 'mutations', 'charges', 'false-waits', 'plot'];

const CONFLICT_VARS = {
  '--primary': 'rgb(220, 20, 60)',
  '--ring': 'rgb(255, 140, 0)',
  '--popover': 'rgb(255, 255, 0)',
  '--destructive': 'rgb(0, 128, 0)',
} as React.CSSProperties;

export function ExpressionIsolationFixture({
  initialAppearance = 'warm',
}: {
  initialAppearance?: Appearance;
}) {
  const [appearance, setAppearance] = useState<Appearance>(initialAppearance);
  const [selected, setSelected] = useState<string | null>(null);
  const [commands, setCommands] = useState(0);
  const counts: Record<string, number> = {
    commands,
    mutations: 0,
    charges: 0,
    'false-waits': 0,
    plot: 0,
  };

  const artStyle: React.CSSProperties =
    appearance === 'warm'
      ? { backgroundColor: '#b45309' }
      : appearance === 'cold'
        ? { backgroundColor: '#0369a1' }
        : appearance === 'conflict'
          ? { ...CONFLICT_VARS, backgroundColor: 'var(--primary)' }
          : {};

  return (
    <Card
      data-testid="expression-fixture"
      data-source-id={EXPRESSION.sourceId}
      data-reader-role={EXPRESSION.readerRole}
      data-permission={EXPRESSION.permission}
      data-status={EXPRESSION.status}
      data-choice-ids={EXPRESSION.choices.map((c) => c.id).join(',')}
      data-target-ids={EXPRESSION.choices.map((c) => c.targetId).join(',')}
      data-appearance={appearance}
      className="w-full max-w-md"
    >
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-medium">{EXPRESSION.title}</h2>
          <Badge variant="secondary">{EXPRESSION.status}</Badge>
        </div>
        <p className="text-xs text-muted-foreground">
          {EXPRESSION.sourceId} · {EXPRESSION.readerRole} ·{' '}
          {EXPRESSION.permission}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {appearance === 'no-art' ? null : (
          <div
            aria-hidden="true"
            data-testid="art"
            style={artStyle}
            className="flex h-16 items-center gap-2 rounded-md p-2"
          >
            <span className="size-6 rounded-full bg-primary" />
            <span className="size-6 rounded-full bg-destructive" />
            <span className="size-6 rounded-full bg-popover ring-2 ring-ring" />
          </div>
        )}
        <p className="text-sm">{EXPRESSION.prose}</p>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="expression-choice">Choice</Label>
          <Select
            items={CHOICE_ITEMS}
            value={selected}
            onValueChange={(value) => setSelected(value)}
          >
            <SelectTrigger id="expression-choice" className="w-60">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {EXPRESSION.choices.map((choice) => (
                <SelectItem
                  key={choice.id}
                  value={choice.id}
                  disabled={choice.disabled}
                  data-choice-id={choice.id}
                  data-target-id={choice.targetId}
                >
                  {choice.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">
            Selected:{' '}
            <span data-testid="selected-id">{selected ?? 'none'}</span>
          </p>
        </div>
        <RadioGroup
          aria-label="Appearance"
          value={appearance}
          onValueChange={(value) => setAppearance(value as Appearance)}
          className="flex flex-wrap gap-x-4 gap-y-2"
        >
          {APPEARANCES.map((item) => (
            <div key={item.id} className="flex items-center gap-2">
              <RadioGroupItem value={item.id} id={`appearance-${item.id}`} />
              <Label htmlFor={`appearance-${item.id}`}>{item.label}</Label>
            </div>
          ))}
        </RadioGroup>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCommands((count) => count + 1)}
          >
            Run synthetic command
          </Button>
          <dl className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {COUNTERS.map((name) => (
              <div key={name} className="flex gap-1">
                <dt>{name}</dt>
                <dd data-counter={name}>{counts[name]}</dd>
              </div>
            ))}
          </dl>
        </div>
      </CardContent>
    </Card>
  );
}
