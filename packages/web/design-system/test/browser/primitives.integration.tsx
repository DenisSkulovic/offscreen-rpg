import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { must } from '../must';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../src';

const root = document.documentElement;
const SCHEMES = ['light', 'dark'] as const;

function resetRoot() {
  for (const key of ['theme', 'contrast', 'motion', 'art']) {
    root.removeAttribute(`data-${key}`);
  }
  root.style.fontSize = '';
}

beforeEach(async () => {
  resetRoot();
  await page.viewport(1024, 768);
});
afterEach(() => {
  cleanup();
  resetRoot();
});

const token = (name: string) =>
  getComputedStyle(root).getPropertyValue(`--${name}`).trim();

/** The computed color a token resolves to, in the browser's rgb() notation. */
function resolvedColor(name: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(--${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

const ITEMS = [
  { value: 'harbor', label: 'Harbor' },
  { value: 'lighthouse', label: 'Lighthouse' },
  { value: 'ferry', label: 'Ferry' },
];

function ChoiceSelect({ label = 'Place' }: { label?: string }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <>
      <Select items={ITEMS} value={value} onValueChange={setValue}>
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent>
          {ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <output data-testid="value">{value ?? 'none'}</output>
    </>
  );
}

function Controls() {
  return (
    <div className="flex flex-col items-start gap-4 p-4">
      <Button>Default</Button>
      <Button size="xs">Extra small</Button>
      <Button size="icon-xs" aria-label="Icon extra small">
        +
      </Button>
      <Input aria-label="Name" />
      <Textarea aria-label="Notes" />
      <div className="flex items-center gap-2">
        <Checkbox id="agree" />
        <Label htmlFor="agree">Agree</Label>
      </div>
      <RadioGroup defaultValue="a" aria-label="Pace">
        <div className="flex items-center gap-2">
          <RadioGroupItem value="a" id="pace-a" />
          <Label htmlFor="pace-a">Slow</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="b" id="pace-b" />
          <Label htmlFor="pace-b">Fast</Label>
        </div>
      </RadioGroup>
      <Switch aria-label="Sound" />
      <ChoiceSelect />
      <Tabs defaultValue="one">
        <TabsList>
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
        </TabsList>
        <TabsContent value="one">First panel</TabsContent>
        <TabsContent value="two">Second panel</TabsContent>
      </Tabs>
    </div>
  );
}

/** True when the point hits the element or one of its descendants. */
function hits(element: Element, x: number, y: number) {
  const hit = document.elementFromPoint(x, y);
  return hit !== null && (hit === element || element.contains(hit));
}

describe('DS-22 focus indication', () => {
  for (const scheme of SCHEMES) {
    it(`DS-22 paints a solid 2px ring outline on keyboard focus (${scheme})`, async () => {
      root.dataset.theme = scheme;
      render(<Controls />);
      const ring = resolvedColor('ring');
      const visited = new Set<Element>();
      for (let i = 0; i < 14; i += 1) {
        await userEvent.tab();
        const focused = must(document.activeElement, 'focused element');
        if (visited.has(focused) || focused === document.body) {
          continue;
        }
        visited.add(focused);
        // Outline width and color may transition in; read the settled value.
        await expect
          .poll(
            () => {
              const style = getComputedStyle(focused);
              return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineColor}`;
            },
            {
              timeout: 2000,
              message: `${String(focused.getAttribute('data-slot'))} ${focused.getAttribute('aria-label') ?? focused.textContent}`,
            },
          )
          .toBe(`solid 2px ${ring}`);
      }
      expect(visited.size).toBeGreaterThanOrEqual(9);
    });
  }
});

/** A target's extent: its border box joined with an enlarged ::after hit area. */
function targetRect(el: Element) {
  const box = el.getBoundingClientRect();
  const rect = {
    left: box.left,
    top: box.top,
    right: box.right,
    bottom: box.bottom,
  };
  const style = getComputedStyle(el);
  const after = getComputedStyle(el, '::after');
  if (
    after.content !== 'none' &&
    after.position === 'absolute' &&
    after.pointerEvents !== 'none'
  ) {
    const px = (value: string) => parseFloat(value) || 0;
    const pad = {
      left: box.left + px(style.borderLeftWidth),
      top: box.top + px(style.borderTopWidth),
      right: box.right - px(style.borderRightWidth),
      bottom: box.bottom - px(style.borderBottomWidth),
    };
    rect.left = Math.min(rect.left, pad.left + px(after.left));
    rect.top = Math.min(rect.top, pad.top + px(after.top));
    rect.right = Math.max(rect.right, pad.right - px(after.right));
    rect.bottom = Math.max(rect.bottom, pad.bottom - px(after.bottom));
  }
  return rect;
}

describe('DS-23 target size', () => {
  it('DS-23 every pointer target spans 24 CSS px each way and overlaps no other target', () => {
    render(<Controls />);
    const targets = [
      ...screen.getAllByRole('button'),
      ...screen.getAllByRole('checkbox'),
      ...screen.getAllByRole('radio'),
      ...screen.getAllByRole('switch'),
      ...screen.getAllByRole('tab'),
      ...screen.getAllByRole('combobox'),
    ];
    const name = (el: Element) =>
      `${el.getAttribute('data-slot') ?? el.tagName} ${el.getAttribute('aria-label') ?? el.textContent}`;
    const rects = targets.map((el) => ({ el, rect: targetRect(el) }));
    for (const { el, rect } of rects) {
      expect(
        rect.right - rect.left,
        `${name(el)} width`,
      ).toBeGreaterThanOrEqual(23.99);
      expect(
        rect.bottom - rect.top,
        `${name(el)} height`,
      ).toBeGreaterThanOrEqual(23.99);
    }
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        if (a.el.contains(b.el) || b.el.contains(a.el)) {
          continue;
        }
        const overlapX =
          Math.min(a.rect.right, b.rect.right) -
          Math.max(a.rect.left, b.rect.left);
        const overlapY =
          Math.min(a.rect.bottom, b.rect.bottom) -
          Math.max(a.rect.top, b.rect.top);
        expect(
          overlapX > 0.5 && overlapY > 0.5,
          `${name(a.el)} overlaps ${name(b.el)}`,
        ).toBe(false);
      }
    }
  });
});

describe('DS-24 states', () => {
  it('DS-24 shows checked state by shape, not only by color', async () => {
    render(<Controls />);
    const checkbox = screen.getByRole('checkbox', { name: 'Agree' });
    expect(checkbox.querySelector('svg')).toBeNull();
    await userEvent.click(checkbox);
    expect(checkbox.querySelector('svg')).not.toBeNull();

    const sound = screen.getByRole('switch', { name: 'Sound' });
    const thumb = must(
      sound.querySelector('[data-slot="switch-thumb"]'),
      'switch thumb',
    );
    const before = thumb.getBoundingClientRect().left;
    await userEvent.click(sound);
    await expect
      .poll(() => thumb.getBoundingClientRect().left)
      .toBeGreaterThan(before);

    const fast = screen.getByRole('radio', { name: 'Fast' });
    expect(fast.querySelector('span span')).toBeNull();
    await userEvent.click(fast);
    expect(fast.querySelector('span span')).not.toBeNull();
  });

  it('DS-24 distinguishes idle, hover, focus, disabled and invalid', async () => {
    render(
      <div className="flex gap-4 p-4">
        <Input aria-label="Idle" />
        <Input aria-label="Disabled" disabled />
        <Input aria-label="Invalid" aria-invalid />
        <Button variant="outline">Hover me</Button>
      </div>,
    );
    const look = (el: Element) => {
      const s = getComputedStyle(el);
      return [
        s.borderColor,
        s.boxShadow,
        s.opacity,
        s.outlineStyle,
        s.backgroundColor,
      ].join('|');
    };
    const idle = look(screen.getByLabelText('Idle'));
    expect(look(screen.getByLabelText('Disabled'))).not.toBe(idle);
    expect(look(screen.getByLabelText('Invalid'))).not.toBe(idle);
    await userEvent.tab();
    expect(screen.getByLabelText('Idle')).toHaveFocus();
    await expect.poll(() => look(screen.getByLabelText('Idle'))).not.toBe(idle);

    const button = screen.getByRole('button', { name: 'Hover me' });
    const resting = look(button);
    await userEvent.hover(button);
    await expect.poll(() => look(button)).not.toBe(resting);
  });
});

describe('DS-20 keyboard interaction', () => {
  it('DS-20 Tabs move focus with arrow keys and activate with Enter', async () => {
    render(<Controls />);
    const one = screen.getByRole('tab', { name: 'One' });
    one.focus();
    await userEvent.keyboard('{ArrowRight}');
    const two = screen.getByRole('tab', { name: 'Two' });
    expect(two).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(two).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Second panel')).toBeVisible();
  });

  it('DS-20 Radio Group moves selection with arrow keys', async () => {
    render(<Controls />);
    screen.getByRole('radio', { name: 'Slow' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Fast' })).toBeChecked();
  });

  it('DS-20 Checkbox and Switch toggle with Space', async () => {
    render(<Controls />);
    const checkbox = screen.getByRole('checkbox', { name: 'Agree' });
    checkbox.focus();
    await userEvent.keyboard(' ');
    expect(checkbox).toBeChecked();
    const sound = screen.getByRole('switch', { name: 'Sound' });
    sound.focus();
    await userEvent.keyboard(' ');
    expect(sound).toBeChecked();
  });

  it('DS-20 Select opens from the keyboard and selects with Enter', async () => {
    render(<Controls />);
    screen.getByRole('combobox', { name: 'Place' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    const listbox = await screen.findByRole('listbox');
    expect(listbox).toBeVisible();
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(() => screen.getByTestId('value').textContent)
      .not.toBe('none');
    expect(screen.getByRole('combobox', { name: 'Place' })).toHaveFocus();
  });

  it('DS-20 Dropdown Menu opens with Enter, moves with arrows and closes with Escape', async () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button />}>Actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuItem>Rename</DropdownMenuItem>
            <DropdownMenuItem>Archive</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const trigger = screen.getByRole('button', { name: 'Actions' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => screen.queryByRole('menu')).not.toBeNull();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });
});

describe('DS-29 tooltip', () => {
  it('DS-29 shows on focus and hover, stays while hovered and closes on Escape', async () => {
    render(
      <TooltipProvider delay={0}>
        <Tooltip>
          <TooltipTrigger render={<Button />}>Details</TooltipTrigger>
          <TooltipContent>Shown on hover and focus</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const trigger = screen.getByRole('button', { name: 'Details' });
    trigger.focus();
    await expect
      .poll(() => screen.queryByText('Shown on hover and focus'))
      .not.toBeNull();
    await userEvent.keyboard('{Escape}');
    await expect
      .poll(() => screen.queryByText('Shown on hover and focus'))
      .toBeNull();

    trigger.blur();
    await userEvent.hover(trigger);
    const content = await screen.findByText('Shown on hover and focus');
    await userEvent.hover(content);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByText('Shown on hover and focus')).not.toBeNull();
  });
});

const OVERLAY_VARS: React.CSSProperties & Record<`--${string}`, string> = {
  '--popover': '#ff00ff',
  '--ring': '#00ff00',
  '--ambience-backdrop': '#003366',
};

function Overlays({ children }: { children?: ReactNode }) {
  return (
    <div data-testid="story-area" style={OVERLAY_VARS}>
      <Popover>
        <PopoverTrigger render={<Button />}>Open popover</PopoverTrigger>
        <PopoverContent>Popover body</PopoverContent>
      </Popover>
      <Dialog>
        <DialogTrigger render={<Button />}>Open dialog</DialogTrigger>
        <DialogContent>
          <DialogTitle>Dialog</DialogTitle>
          <DialogDescription>Dialog body.</DialogDescription>
          <ChoiceSelect label="Inner place" />
          {children}
        </DialogContent>
      </Dialog>
    </div>
  );
}

describe('DS-16 and DS-17 overlays', () => {
  it('DS-16 a portalled overlay takes the root theme, not the opener area', async () => {
    render(<Overlays />);
    await userEvent.click(screen.getByRole('button', { name: 'Open popover' }));
    const body = await screen.findByText('Popover body');
    const popup = must(
      body.closest('[data-slot="popover-content"]'),
      'popover content',
    );
    expect(getComputedStyle(popup).backgroundColor).toBe(
      resolvedColor('popover'),
    );
    expect(token('popover')).not.toBe('#ff00ff');
  });

  it('DS-17 a nested overlay is drawn above its parent and the page', async () => {
    render(<Overlays />);
    await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dialog' });
    const box = dialog.getBoundingClientRect();
    expect(hits(dialog, box.left + box.width / 2, box.top + 8)).toBe(true);

    screen.getByRole('combobox', { name: 'Inner place' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    const listbox = await screen.findByRole('listbox');
    const option = await screen.findByRole('option', { name: 'Ferry' });
    const ob = option.getBoundingClientRect();
    expect(hits(listbox, ob.left + ob.width / 2, ob.top + ob.height / 2)).toBe(
      true,
    );
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Dialog' })).toBeVisible();
  });
});

describe('DS-9 and DS-35 text size and reflow', () => {
  it('DS-9 controls scale with the root text size', () => {
    render(<Controls />);
    const button = screen.getByRole('button', { name: 'Default' });
    const input = screen.getByLabelText('Name');
    const before = { button: button.offsetHeight, input: input.offsetHeight };
    root.style.fontSize = '200%';
    expect(button.offsetHeight).toBeGreaterThanOrEqual(before.button * 1.9);
    expect(input.offsetHeight).toBeGreaterThanOrEqual(before.input * 1.9);
  });

  it('DS-35 at 320 px with 200 % text and text spacing nothing scrolls sideways or clips', async () => {
    await page.viewport(320, 640);
    root.style.fontSize = '200%';
    const spacing = document.createElement('style');
    spacing.textContent =
      '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }';
    document.head.append(spacing);
    try {
      render(<Controls />);
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
      for (const el of document.querySelectorAll<HTMLElement>(
        '[data-slot] , button, label',
      )) {
        const style = getComputedStyle(el);
        if (style.overflowX === 'hidden' || style.overflow === 'hidden') {
          const name = el.getAttribute('data-slot') ?? el.tagName;
          expect(el.scrollWidth, name).toBeLessThanOrEqual(el.clientWidth + 1);
        }
      }
    } finally {
      spacing.remove();
    }
  });
});

describe('DS-40 preferences outrank story styling', () => {
  it('DS-40 the root motion setting stops a story area animation and keeps focus visible', async () => {
    root.dataset.motion = 'reduce';
    render(<Overlays />);
    await userEvent.click(screen.getByRole('button', { name: 'Open dialog' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dialog' });
    expect(getComputedStyle(dialog).animationName).toBe('none');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => screen.queryByRole('dialog')).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    expect(trigger).toHaveFocus();
    expect(getComputedStyle(trigger).outlineStyle).toBe('solid');
  });
});
