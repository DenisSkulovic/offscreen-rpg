import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';
import { Button, TonedItem } from '../../src';
import { must } from '../must';

const root = document.documentElement;
const setForcedColors = (value: 'active' | 'none') =>
  cdp().send('Emulation.setEmulatedMedia', {
    features: [{ name: 'forced-colors', value }],
  });

afterEach(async () => {
  cleanup();
  delete root.dataset.art;
  delete root.dataset.contrast;
  delete root.dataset.motion;
  await setForcedColors('none');
});

const look = (element: Element) => {
  const style = getComputedStyle(element);
  return {
    color: style.color,
    background: style.backgroundColor,
    border: `${style.borderTopWidth} ${style.borderTopColor}`,
    shadow: style.boxShadow,
    height: element.getBoundingClientRect().height,
  };
};

function Pairs() {
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="outline">Plain</Button>
      <Button variant="outline" tone="red" glow sign="combat">
        Toned
      </Button>
      <TonedItem>Plain item</TonedItem>
      <TonedItem tone="red" glow sign="combat">
        Toned item
      </TonedItem>
    </div>
  );
}

const button = (name: string) => screen.getByRole('button', { name });
const item = (text: string) => must(screen.getByText(text).parentElement, text);

const VARIANTS = [
  'default',
  'outline',
  'secondary',
  'ghost',
  'destructive',
  'link',
] as const;

describe('tones in a browser', () => {
  it.each(VARIANTS)(
    'DS-72 a plain %s button looks as one without a tone, also under the pointer',
    async (variant) => {
      root.dataset.motion = 'reduce';
      render(
        <div className="flex flex-col items-start gap-8">
          <Button variant={variant}>None</Button>
          <Button variant={variant} tone="plain">
            Plain
          </Button>
        </div>,
      );
      expect(look(button('Plain'))).toEqual(look(button('None')));
      await userEvent.hover(button('None'));
      const hovered = look(button('None'));
      await userEvent.hover(button('Plain'));
      expect(look(button('Plain'))).toEqual(hovered);
    },
  );

  it('DS-77 answers the pointer, also as a part of a dialog', async () => {
    root.dataset.motion = 'reduce';
    render(
      <div className="flex flex-col items-start gap-8">
        <Button tone="red">Own</Button>
        <Button tone="red" data-slot="alert-dialog-action">
          Lent
        </Button>
        <TonedItem tone="red">Item</TonedItem>
      </div>,
    );
    const rest = look(button('Own')).background;
    await userEvent.hover(button('Own'));
    expect(look(button('Own')).background).not.toBe(rest);
    await userEvent.hover(button('Lent'));
    expect(look(button('Lent')).background).not.toBe(rest);
    await userEvent.hover(item('Item'));
    expect(look(item('Item')).background).toBe(rest);
  });

  it('DS-72 DS-74 colors the part and glows without taking room', () => {
    render(
      <>
        <Button variant="outline">Plain</Button>
        <Button variant="outline" tone="red">
          Flat
        </Button>
        <Button variant="outline" tone="red" glow>
          Lit
        </Button>
      </>,
    );
    const flat = look(button('Flat'));
    const lit = look(button('Lit'));
    expect(flat.background).not.toBe(look(button('Plain')).background);
    expect(flat.shadow).toBe('none');
    expect(lit.shadow).not.toBe('none');
    expect(lit.height).toBe(flat.height);
  });

  it('DS-78 shows the focus and the disabled state as without a tone', async () => {
    root.dataset.motion = 'reduce';
    render(
      <>
        <Button variant="outline">Plain</Button>
        <Button variant="outline" tone="red" glow>
          Toned
        </Button>
        <Button tone="red" disabled>
          Off
        </Button>
      </>,
    );
    const focus = async (name: string) => {
      await userEvent.tab();
      expect(button(name)).toHaveFocus();
      const style = getComputedStyle(button(name));
      return [
        style.outlineStyle,
        style.outlineWidth,
        style.outlineColor,
        style.borderTopColor,
      ];
    };
    const plain = await focus('Plain');
    expect(await focus('Toned')).toEqual(plain);
    expect(getComputedStyle(button('Off')).opacity).toBe('0.5');
  });

  it.each(['forced colors', 'no art'])(
    'DS-79 looks as without tone, glow and sign under %s',
    async (setting) => {
      if (setting === 'no art') {
        root.dataset.art = 'off';
      } else {
        await setForcedColors('active');
      }
      root.dataset.motion = 'reduce';
      render(<Pairs />);
      expect(look(button('Toned'))).toEqual(look(button('Plain')));
      expect(look(item('Toned item'))).toEqual(look(item('Plain item')));
      const signs = document.querySelectorAll('[data-slot="sign"]');
      expect(signs).toHaveLength(2);
      for (const sign of signs) {
        expect(getComputedStyle(sign).display).toBe('none');
      }
    },
  );

  it('DS-80 keeps the border and drops the glow with more contrast', () => {
    root.dataset.contrast = 'more';
    render(<Pairs />);
    const probe = document.createElement('i');
    probe.style.color = 'var(--tone-red-border)';
    document.body.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    for (const element of [button('Toned'), item('Toned item')]) {
      expect(look(element).shadow).toBe('none');
      expect(look(element).border).toBe(`1px ${color}`);
    }
  });
});
