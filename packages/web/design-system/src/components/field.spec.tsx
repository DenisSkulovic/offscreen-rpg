import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldItem,
  FieldLabel,
  FieldTitle,
} from './field';
import { Input } from './input';
import { RadioGroup, RadioGroupItem } from './radio-group';
import { Textarea } from './textarea';

/** A code field as a feature writes it: no identifier anywhere. */
function CodeField({
  error,
  ...props
}: { error?: string } & React.ComponentProps<typeof Input>) {
  return (
    <Field invalid={error !== undefined}>
      <FieldLabel>Code</FieldLabel>
      <Input {...props} />
      <FieldDescription>Printed on the card.</FieldDescription>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

const code = () => screen.getByRole('textbox', { name: 'Code' });

describe('Field', () => {
  it('DS-33 names and describes the control, without an identifier from the caller', () => {
    render(<CodeField />);
    expect(code()).toBe(screen.getByLabelText('Code'));
    expect(code()).toHaveAccessibleDescription('Printed on the card.');
    expect(code()).toBeValid();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('DS-62 DS-33 adds an error after the help as an alert, without moving the focus', async () => {
    const { rerender } = render(<CodeField />);
    await userEvent.click(code());
    rerender(<CodeField error="Enter a valid code." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid code.');
    expect(code()).toHaveFocus();
    expect(code()).toBeInvalid();
    expect(code()).toHaveAccessibleDescription(
      'Printed on the card. Enter a valid code.',
    );

    rerender(<CodeField />);
    expect(code()).toBeValid();
    expect(code()).toHaveAccessibleDescription('Printed on the card.');
  });

  it('DS-33 links a control that has an identifier and a description of its own', () => {
    render(
      <>
        <CodeField id="own" aria-describedby="format" />
        <p id="format">Six letters.</p>
      </>,
    );
    expect(code()).toHaveAttribute('id', 'own');
    expect(screen.getByLabelText('Code')).toBe(code());
    expect(screen.getByText('Code')).toHaveAttribute('for', 'own');
    expect(code()).toHaveAccessibleDescription(
      'Six letters. Printed on the card.',
    );
  });

  it.each([
    ['required', { required: true }, '{Backspace}'],
    ['a pattern', { pattern: '[a-z]' }, '1'],
  ])(
    'DS-62 leaves it to the caller whether a value that breaks %s is invalid',
    async (_rule, constraint, keys) => {
      const onKeyDown = vi.fn();
      render(
        <CodeField defaultValue="a" onKeyDown={onKeyDown} {...constraint} />,
      );
      await userEvent.type(code(), `${keys}{Enter}`);
      expect(onKeyDown).toHaveBeenCalledTimes(2);
      expect(code()).not.toHaveAttribute('aria-invalid');
      expect(code().closest('[data-slot="field"]')).not.toHaveAttribute(
        'data-invalid',
      );
    },
  );

  it('DS-62 forgets an error of the server when the caller does, also when the value was removed', async () => {
    const { rerender } = render(
      <CodeField required defaultValue="a" error="Already used." />,
    );
    await userEvent.type(code(), '{Backspace}');
    expect(code()).toHaveAttribute('aria-invalid', 'true');
    rerender(<CodeField required defaultValue="a" />);
    expect(code()).not.toHaveAttribute('aria-invalid');
  });

  it('DS-62 DS-25 disables its control, which is then not shown as invalid', () => {
    render(
      <Field disabled invalid>
        <FieldLabel>Code</FieldLabel>
        <Input />
      </Field>,
    );
    expect(code()).toBeDisabled();
    expect(code()).not.toHaveAttribute('aria-invalid');
  });

  it('DS-34 passes className and native attributes to its elements', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <Field ref={ref} id="code-field" className="w-auto" data-testid="field">
        <FieldLabel className="font-normal">Code</FieldLabel>
        <Input />
      </Field>,
    );
    expect(screen.getByTestId('field')).toHaveClass('flex', 'w-auto');
    expect(ref.current).toHaveAttribute('id', 'code-field');
    expect(screen.getByText('Code')).toHaveClass('font-normal');
    expect(screen.getByText('Code')).not.toHaveClass('font-medium');
  });
});

describe('Field around a Textarea', () => {
  it('DS-33 DS-34 links it, and keeps what the caller passes to it', async () => {
    const onChange = vi.fn();
    render(
      <Field invalid>
        <FieldLabel>Note</FieldLabel>
        <Textarea
          id="own"
          name="note"
          rows={4}
          aria-describedby="format"
          onChange={onChange}
        />
        <FieldDescription>Kept private.</FieldDescription>
        <FieldError>Too long.</FieldError>
        <p id="format">Plain text.</p>
      </Field>,
    );
    const note = screen.getByRole('textbox', { name: 'Note' });
    expect(note.tagName).toBe('TEXTAREA');
    expect(note).toHaveAttribute('id', 'own');
    expect(note).toHaveAttribute('name', 'note');
    expect(note).toHaveAttribute('rows', '4');
    expect(note).toBeInvalid();
    expect(note).toHaveAccessibleDescription(
      'Plain text. Kept private. Too long.',
    );
    await userEvent.type(note, 'a');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(note).toHaveValue('a');
  });
});

describe('Field around a Radio Group', () => {
  it('DS-61 DS-62 names the group and each of its options', async () => {
    render(
      <Field invalid>
        <FieldTitle>Pace</FieldTitle>
        <RadioGroup>
          {['Slow', 'Fast'].map((pace) => (
            <FieldItem key={pace}>
              <RadioGroupItem value={pace} />
              <FieldLabel>{pace}</FieldLabel>
            </FieldItem>
          ))}
        </RadioGroup>
        <FieldDescription>How often a passage arrives.</FieldDescription>
        <FieldError>Choose one.</FieldError>
      </Field>,
    );
    const group = screen.getByRole('radiogroup', { name: 'Pace' });
    expect(group).toHaveAccessibleDescription(
      'How often a passage arrives. Choose one.',
    );
    expect(group).toHaveAttribute('aria-invalid', 'true');
    await userEvent.click(screen.getByText('Fast'));
    expect(screen.getByRole('radio', { name: 'Fast' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Slow' })).not.toBeChecked();
  });
});
