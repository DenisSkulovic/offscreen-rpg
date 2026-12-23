import { composeStories } from '@storybook/react-vite';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import * as fieldStories from '../../stories/field.stories';
import { Field, FieldError, FieldLabel } from './field';
import { Input } from './input';

describe('Field error', () => {
  it('DS-33 shows FieldError text and keeps the caller-set aria-invalid', () => {
    render(
      <Field data-invalid="true">
        <FieldLabel htmlFor="core-code">Code</FieldLabel>
        <Input id="core-code" aria-invalid defaultValue="bad" />
        <FieldError>Enter a valid code.</FieldError>
      </Field>,
    );
    const control = screen.getByLabelText('Code');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid code.');
    expect(control).toHaveAttribute('aria-invalid', 'true');
  });

  it('lists each distinct error once, keyed by its message', () => {
    render(
      <FieldError
        errors={[
          { message: 'Too short.' },
          { message: 'Too short.' },
          undefined,
          { message: 'Needs a digit.' },
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Too short.',
      'Needs a digit.',
    ]);
  });

  it('renders a single message from the errors prop', () => {
    render(
      <Field>
        <FieldLabel htmlFor="core-email">Email</FieldLabel>
        <Input id="core-email" aria-invalid />
        <FieldError errors={[{ message: 'Invalid email.' }]} />
      </Field>,
    );
    expect(screen.getByText('Invalid email.')).toBeVisible();
    expect(screen.getByLabelText('Email')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });
});

const Fields = composeStories(fieldStories);

describe('Field stories', () => {
  it('DS-33 links field help and error text through aria-describedby', () => {
    render(
      <>
        <Fields.Default />
        <Fields.WithError />
      </>,
    );
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(
      'We never share your email.',
    );
    const code = screen.getByLabelText('Code');
    expect(code).toHaveAccessibleDescription('Enter a valid code.');
    expect(code).toHaveAttribute('aria-invalid', 'true');
  });
});
