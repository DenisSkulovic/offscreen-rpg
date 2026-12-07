import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Alert, AlertDescription, AlertTitle } from '../src/components/alert';
import { Badge } from '../src/components/badge';
import { Checkbox } from '../src/components/checkbox';
import { Label } from '../src/components/label';
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from '../src/components/progress';
import { RadioGroup, RadioGroupItem } from '../src/components/radio-group';
import { Switch } from '../src/components/switch';
import { Skeleton } from '../src/components/skeleton';
import { Spinner } from '../src/components/spinner';

describe('Checkbox', () => {
  it('associates a label and reflects checked and unchecked states', async () => {
    const onCheckedChange = vi.fn();
    render(
      <>
        <Checkbox id="ff-agree" onCheckedChange={onCheckedChange} />
        <Label htmlFor="ff-agree">Agree</Label>
      </>,
    );
    const control = screen.getByRole('checkbox', { name: 'Agree' });
    expect(control).toHaveAttribute('data-slot', 'checkbox');
    expect(control).not.toBeChecked();

    await userEvent.click(control);
    expect(control).toBeChecked();
    expect(onCheckedChange).toHaveBeenCalled();

    await userEvent.click(control);
    expect(control).not.toBeChecked();
  });

  it('does not toggle when disabled', async () => {
    const onCheckedChange = vi.fn();
    render(
      <>
        <Checkbox id="ff-locked" disabled onCheckedChange={onCheckedChange} />
        <Label htmlFor="ff-locked">Locked</Label>
      </>,
    );
    const control = screen.getByRole('checkbox', { name: 'Locked' });
    expect(control).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(control);
    await userEvent.click(control);
    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(control).not.toBeChecked();
  });
});

describe('RadioGroup', () => {
  it('selects exactly one option by value', async () => {
    const onValueChange = vi.fn();
    render(
      <RadioGroup onValueChange={onValueChange}>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="alpha" id="ff-alpha" />
          <Label htmlFor="ff-alpha">Alpha</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="beta" id="ff-beta" />
          <Label htmlFor="ff-beta">Beta</Label>
        </div>
      </RadioGroup>,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Beta' }));
    expect(
      onValueChange.mock.calls[onValueChange.mock.calls.length - 1]?.[0],
    ).toBe('beta');
    expect(screen.getByRole('radio', { name: 'Beta' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Alpha' })).not.toBeChecked();

    await userEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
    expect(
      onValueChange.mock.calls[onValueChange.mock.calls.length - 1]?.[0],
    ).toBe('alpha');
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Beta' })).not.toBeChecked();
  });
});

describe('Switch', () => {
  it('forwards ref and ignores interaction when disabled', async () => {
    const ref = createRef<HTMLButtonElement>();
    const onCheckedChange = vi.fn();
    render(
      <Switch
        ref={ref}
        disabled
        onCheckedChange={onCheckedChange}
        aria-label="Feature toggle"
      />,
    );
    const control = screen.getByRole('switch', { name: 'Feature toggle' });
    expect(ref.current).toBe(control);
    await userEvent.click(control);
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});

describe('Progress', () => {
  it('names determinate progress with label and value parts', () => {
    render(
      <Progress value={60}>
        <ProgressLabel>Export</ProgressLabel>
        <ProgressValue />
      </Progress>,
    );
    expect(screen.getByText('Export')).toHaveAttribute(
      'data-slot',
      'progress-label',
    );
    const root = screen.getByRole('progressbar');
    expect(root).toHaveAttribute('data-slot', 'progress');
    expect(screen.getByText('60%')).toHaveAttribute(
      'data-slot',
      'progress-value',
    );
  });

  it('exposes indeterminate progress without a fake percentage', () => {
    render(
      <Progress value={null} aria-label="Busy">
        <ProgressLabel>Busy</ProgressLabel>
      </Progress>,
    );
    const bar = screen.getByRole('progressbar', { name: 'Busy' });
    expect(bar).toHaveAttribute('data-slot', 'progress');
    expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
  });
});

describe('Alert', () => {
  it('uses caller-provided role and live region text', () => {
    render(
      <Alert role="status" aria-live="polite">
        <AlertTitle>Saved</AlertTitle>
        <AlertDescription>Your draft was stored.</AlertDescription>
      </Alert>,
    );
    const live = screen.getByRole('status');
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveAttribute('data-slot', 'alert');
    expect(live).toHaveTextContent('Saved');
    expect(live).toHaveTextContent('Your draft was stored.');
  });
});

describe('Badge', () => {
  it('carries status text beyond color alone', () => {
    render(<Badge variant="destructive">Validation failed</Badge>);
    expect(screen.getByText('Validation failed')).toBeVisible();
    expect(screen.getByText('Validation failed')).toHaveAttribute(
      'data-slot',
      'badge',
    );
  });
});

describe('forms feedback exports', () => {
  it('exposes named components as functions', () => {
    expect(typeof Checkbox).toBe('function');
    expect(typeof RadioGroup).toBe('function');
    expect(typeof RadioGroupItem).toBe('function');
    expect(typeof Switch).toBe('function');
    expect(typeof Badge).toBe('function');
    expect(typeof Alert).toBe('function');
    expect(typeof Progress).toBe('function');
  });
});

describe('Spinner and Skeleton semantics', () => {
  it('is decorative by default with no unsolicited status or name', () => {
    const { container } = render(<Spinner />);
    const svg = container.querySelector('[data-slot="spinner"]');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).not.toHaveAttribute('role');
    expect(svg).not.toHaveAttribute('aria-label');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('exposes a caller-named spinner as an accessible status', () => {
    render(<Spinner aria-label="Loading ledger" />);
    expect(screen.getByRole('status', { name: 'Loading ledger' })).toBeTruthy();
  });

  it('keeps Skeleton inert', () => {
    const { container } = render(<Skeleton className="h-4 w-24" />);
    const node = container.querySelector('[data-slot="skeleton"]');
    expect(node).not.toHaveAttribute('role');
    expect(node).not.toHaveAttribute('aria-label');
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('Toggle control className', () => {
  it('applies string and state-callback classes beside the focus outline', () => {
    render(
      <>
        <Checkbox
          aria-label="Box"
          defaultChecked
          className={(state) => (state.checked ? 'box-on' : 'box-off')}
        />
        <RadioGroup defaultValue="one">
          <RadioGroupItem
            value="one"
            aria-label="Dot"
            className={(state) => (state.checked ? 'dot-on' : 'dot-off')}
          />
        </RadioGroup>
        <Switch
          aria-label="Flip"
          className={(state) => (state.checked ? 'flip-on' : 'flip-off')}
        />
        <Checkbox aria-label="Plain box" className="string-mark" />
      </>,
    );
    const targets = [
      [screen.getByRole('checkbox', { name: 'Box' }), 'box-on'],
      [screen.getByRole('radio', { name: 'Dot' }), 'dot-on'],
      [screen.getByRole('switch', { name: 'Flip' }), 'flip-off'],
      [screen.getByRole('checkbox', { name: 'Plain box' }), 'string-mark'],
    ] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(
        mark,
        'focus-visible:outline-solid',
        'focus-visible:outline-2',
        'focus-visible:outline-ring',
        'focus-visible:outline-offset-2',
      );
      expect(target).not.toHaveClass('outline-none');
    }
  });
});
